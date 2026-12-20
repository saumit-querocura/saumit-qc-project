"""Variable-length residual temporal encoder for character CTC."""
import torch
from torch import nn


class Acoustic(nn.Module):
    def __init__(self, alphabet):
        super().__init__()
        self.alphabet = alphabet
        self.input = nn.Conv1d(80, 96, 5, stride=2, padding=2)
        self.blocks = nn.ModuleList([
            nn.Sequential(nn.LayerNorm(96), nn.Linear(96, 96), nn.GELU(),
                          nn.Dropout(.1)) for _ in range(5)])
        self.context = nn.ModuleList([
            nn.Conv1d(96, 96, 5, padding=2*d, dilation=d) for d in (1, 2, 4, 8, 1)])
        self.head = nn.Sequential(nn.LayerNorm(96), nn.Linear(96, len(alphabet)+1))

    def forward(self, x, lengths):
        h = self.input(x.transpose(1, 2)).transpose(1, 2)
        sizes = (lengths + 1) // 2
        mask = torch.arange(h.size(1), device=x.device)[None, :] < sizes.to(x.device)[:, None]
        for conv, block in zip(self.context, self.blocks):
            h = h * mask.unsqueeze(-1)
            h = h + block(conv(h.transpose(1, 2)).transpose(1, 2))
        return self.head(h).log_softmax(-1).transpose(0, 1), sizes

    @torch.no_grad()
    def evidence(self, x, views=1):
        """Average log evidence on aligned frequency and rate variants."""
        if views not in (1, 3, 5):
            raise ValueError('Choose one, three or five views')
        inputs = [x]
        if views >= 3:
            padded = nn.functional.pad(x,(1,1))
            inputs.extend((padded[:,:-2], padded[:,2:]))
        if views == 5:
            for rate in (.94,1.06):
                variant = nn.functional.interpolate(x.T[None],size=max(1,round(len(x)*rate)),
                                                    mode='linear',align_corners=False)
                inputs.append(variant[0].T)
        lengths = torch.tensor([len(v) for v in inputs])
        batch = nn.utils.rnn.pad_sequence(inputs, batch_first=True)
        logp, sizes = self(batch,lengths)
        aligned = []
        for i,n in enumerate(sizes.tolist()):
            z = logp[:n,i]
            if n != sizes[0].item():
                z = nn.functional.interpolate(z.T[None],size=int(sizes[0]),
                                               mode='linear',align_corners=False)[0].T
            aligned.append(z)
        if views == 1:
            return aligned[0]
        # The unmodified recording contributes half the evidence.
        return ((aligned[0]+torch.stack(aligned[1:]).mean(0))*.5).log_softmax(-1)

    @torch.no_grad()
    def decode(self, x):
        if x is None:
            return ''
        p = self.evidence(x,getattr(self,'views',1))
        if getattr(self,'temperature',1.) != 1.:
            p = (p / self.temperature).log_softmax(-1)
        if getattr(self, 'beam_width', 0):
            return beam_text(p, self.alphabet, self.beam_width, getattr(self,'vocabulary',None), getattr(self,'prior',None), consensus=getattr(self,'consensus',False))
        return self.text(p)

    def text(self, p):
        ids = p.argmax(-1).unique_consecutive().tolist()
        return ''.join(self.alphabet[i-1] for i in ids if i).strip()


def consensus_text(beam):
    """Pick a surviving transcript minimizing expected word edits across the beam."""
    masses = {}
    for key, scores in beam.items():
        words = tuple(key.split())
        masses[words] = masses.get(words,0.) + sum(scores)
    # Common prefix words have zero effect on pairwise edit distance.
    common = 0
    while all(len(w)>common for w in masses) and len({w[common] for w in masses})==1:
        common += 1
    risks = dict.fromkeys(masses,0.)
    candidates = list(masses)
    for i,left in enumerate(candidates):
        for right in candidates[:i]:
            b = right[common:]
            row = list(range(len(b)+1))
            for j,word in enumerate(left[common:],1):
                prev,row = row,[j]
                for k,other in enumerate(b,1):
                    row.append(min(prev[k]+1,row[-1]+1,prev[k-1]+int(word!=other)))
            risks[left] += masses[right]*row[-1]
            risks[right] += masses[left]*row[-1]
    return ' '.join(min(masses,key=lambda w:(risks[w],-masses[w])))


def beam_text(log_probs, alphabet, width=8, vocabulary=None, prior=None, consensus=False, return_beam=False):
    """Sum CTC paths for each prefix, keeping blank and symbol endings separate."""
    from collections import defaultdict
    import heapq
    neutral = (1.,)*len(alphabet)
    beam = {'': (1., 0.)}
    for frame in log_probs.exp().tolist():
        scores = defaultdict(lambda: [0., 0.])
        for prefix, (blank, symbol) in beam.items():
            total = blank + symbol
            scores[prefix][0] += total * frame[0]
            factors = prior.factors(prefix) if prior else neutral
            for c, prob, factor in zip(alphabet, frame[1:], factors):
                if prefix.endswith(c):
                    scores[prefix][1] += symbol * prob
                    scores[prefix+c][1] += blank * prob * factor
                else:
                    scores[prefix+c][1] += total * prob * factor
        top = heapq.nlargest(width, scores, key=lambda key: sum(scores[key]))
        scale = sum(scores[top[0]])
        beam = {k: (scores[k][0]/scale, scores[k][1]/scale) for k in top}
    if vocabulary:
        # Soft reranking leaves novel names and terms possible.
        def rank(key):
            import math
            unknown = sum(word not in vocabulary for word in key.split())
            return math.log(max(sum(beam[key]), 1e-300)) - 3 * unknown
        if not consensus and not return_beam:
            return max(beam, key=rank).strip()
        beam = {k:(math.exp(rank(k)),0.) for k in beam}
    if return_beam:
        return beam
    if consensus:
        return consensus_text(beam)
    return next(iter(beam)).strip()
