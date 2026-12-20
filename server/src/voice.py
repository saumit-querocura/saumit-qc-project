"""Train from scratch, evaluate, or decode one clip. No pretrained resources."""
import argparse
import json
import random
import subprocess
import sys
from pathlib import Path

import torch
from torch import nn

torch.set_num_threads(2)


def waveform(source, packet=None):
    raw = subprocess.run(
        ["ffmpeg", "-nostdin", "-v", "error", "-protocol_whitelist", "pipe",
         "-f", "matroska" if source is None else "wav", "-i", "pipe:0",
         "-vn", "-t", "30", "-ac", "1", "-ar", "16000", "-f", "s16le", "pipe:1"],
        input=packet if packet is not None else (sys.stdin.buffer.read() if source is None else source.read_bytes()),
        capture_output=True, timeout=10, check=True).stdout
    if not raw:
        return torch.empty(0)
    return torch.frombuffer(bytearray(raw), dtype=torch.int16).float() / 32768


def features(source, packet=None):
    return spectrum(waveform(source, packet))


def segments(audio):
    """Split on sustained low energy, preserving 40 ms of context on each side."""
    if audio.numel() < 6400:
        yield audio
        return
    frames = audio.unfold(0, 320, 320).square().mean(1)
    level = max(1e-7, float(frames.quantile(.95)) * .001)
    active = (frames > level).nonzero().flatten().tolist()
    start = 0
    for left, right in zip(active, active[1:]):
        if right - left >= 13 and (left+1)*320-start >= 1600:
            yield audio[start:(left+3)*320]
            start = (right-2)*320
    yield audio[start:]


def recognize(model, source, packet=None, split=False):
    audio = waveform(source, packet)
    chunks = segments(audio) if split else [audio]
    return ' '.join(filter(None, (model.decode(spectrum(chunk)) for chunk in chunks)))


def spectrum(audio):
    if audio.numel() < 400 or audio.square().mean() < 1e-7:
        return None
    power = torch.stft(audio, 400, 160, window=torch.hann_window(400),
                       return_complex=True).abs().square()
    edges = 700 * (torch.linspace(0, 1, 82).mul(2.521274).exp() - 1)
    hz = torch.arange(201) * 40
    ramps = (hz - edges[:-1, None]) / edges.diff()[:, None]
    bank = torch.minimum(ramps[:-1], 1 - ramps[1:]).clamp(min=0)
    x = (bank @ power + 1e-6).log().T
    return (x - x.mean(0)) / x.std(0).clamp(min=0.1)


class Voice(nn.Module):
    def __init__(self, alphabet):
        super().__init__()
        self.alphabet = alphabet
        self.front = nn.Sequential(nn.Conv1d(80, 128, 5, 2, 2), nn.GELU(),
                                   nn.Conv1d(128, 128, 3, 1, 1), nn.GELU())
        self.context = nn.GRU(128, 128, 2, bidirectional=True, dropout=.1)
        self.readout = nn.Linear(256, len(alphabet) + 1)

    def forward(self, x):
        frames = self.front(x.T).T
        return self.readout(self.context(frames)[0]).log_softmax(-1)

    @torch.no_grad()
    def decode(self, x):
        if x is None:
            return ''
        p = self(x)
        if getattr(self, 'beam_width', 0):
            from acoustic import beam_text
            return beam_text(p, self.alphabet, self.beam_width, getattr(self, 'vocabulary', None), getattr(self,'prior',None))
        ids = p.argmax(-1).unique_consecutive()
        return ''.join(self.alphabet[i-1] for i in ids.tolist() if i).strip()


def rows(path):
    for line in path.read_text(encoding="utf-8-sig").splitlines():
        name, label = line.split('\t', 1)
        yield path.parent / name, ' '.join(label.lower().split())


def edits(ref, hyp):
    prev = list(range(len(hyp)+1))
    for i, a in enumerate(ref, 1):
        cur = [i]
        for j, b in enumerate(hyp, 1):
            cur.append(min(cur[-1]+1, prev[j]+1, prev[j-1]+int(a != b)))
        prev = cur
    return prev[-1]


def main():
    p = argparse.ArgumentParser()
    p.add_argument('mode', choices=['train', 'evaluate', 'decode', 'serve'])
    p.add_argument('model', type=Path)
    p.add_argument('data', nargs='?', type=Path)
    p.add_argument('--epochs', type=int, default=20)
    p.add_argument('--beam', type=int, default=0, choices=range(0,33))
    p.add_argument('--vocab', type=Path, help='Optional UTF-8 training word list for beam rescoring')
    p.add_argument('--split-pauses', action='store_true')
    args = p.parse_args()
    if args.vocab and not args.beam:
        p.error('--vocab requires --beam')
    torch.manual_seed(42)
    random.seed(42)
    if args.mode == 'train':
        data = list(rows(args.data))
        alphabet = ''.join(sorted(set(' '.join(y for _, y in data))))
        model = Voice(alphabet)
        opt = torch.optim.AdamW(model.parameters(), lr=.001)
        for epoch in range(args.epochs):
            random.shuffle(data)
            total = 0
            for file, label in data:
                x = features(file)
                if x is None or not label:
                    raise ValueError(f'Missing speech or transcript in {file}')
                y = torch.tensor([alphabet.index(c)+1 for c in label])
                probs = model(x)
                loss = nn.functional.ctc_loss(probs, y, torch.tensor(len(probs)), torch.tensor(len(y)))
                if not torch.isfinite(loss):
                    raise ValueError(f'Check transcript length for {file}')
                opt.zero_grad()
                loss.backward()
                nn.utils.clip_grad_norm_(model.parameters(), 5)
                opt.step()
                total += loss.item()
            print(epoch+1, total/len(data), flush=True)
            torch.save(dict(alphabet=alphabet, state=model.state_dict()), args.model)
        return
    saved = torch.load(args.model, map_location='cpu', weights_only=True)
    if saved.get('architecture') == 'temporal1':
        from acoustic import Acoustic
        model = Acoustic(saved['alphabet'])
    else:
        model = Voice(saved['alphabet'])
    model.beam_width = args.beam
    if args.vocab:
        model.vocabulary = set(args.vocab.read_text(encoding='utf-8-sig').lower().split())
    if 'history' in saved:
        from language import attach
        attach(model, saved)
    model.load_state_dict(saved['state'])
    model.eval()
    if args.mode == 'serve':
        while True:
            header = sys.stdin.buffer.read(4)
            if not header:
                return
            size = int.from_bytes(header, 'big')
            if len(header) != 4 or not 0 < size <= 6 * 1024**2:
                raise ValueError('Invalid speech frame')
            packet = sys.stdin.buffer.read(size)
            if len(packet) != size:
                raise EOFError('Incomplete speech frame')
            print(json.dumps({'text': recognize(model, None, packet, args.split_pauses)}), flush=True)
            del packet
    elif args.mode == 'decode':
        print(json.dumps({'text': recognize(model, None, split=args.split_pauses)}))
    else:
        errors = count = chars = ce = empty = 0
        for file, label in rows(args.data):
            ref = label.split()
            text = recognize(model, file, split=args.split_pauses)
            errors += edits(ref, text.split())
            ce += edits(label, text)
            chars += len(label)
            empty += int(not text)
            count += len(ref)
        print(json.dumps({'word_error_rate': errors/count, 'reference_words': count,
                          'character_error_rate': ce/chars, 'empty': empty}))


if __name__ == '__main__':
    main()
