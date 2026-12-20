"""Fit a character history model from authorized training transcripts only."""
import argparse
from collections import Counter, defaultdict
from pathlib import Path
import torch


def fit(lines, order=5):
    counts = defaultdict(Counter)
    for line in lines:
        history = ' '
        for token in line.strip().lower() + ' ':
            for n in range(min(len(history), order)+1):
                counts[history[len(history)-n:]][token] += 1
            history = (history + token)[-order:]
    return {key: dict(freq) for key, freq in counts.items()}


class Prior:
    def __init__(self, counts, alphabet, weight=.45):
        self.counts = counts
        self.alphabet = alphabet
        self.weight = weight
        self.order = max(map(len, counts))
        self.cache = {}

    def factors(self, prefix):
        key = (' ' + prefix)[-self.order:]
        while key not in self.counts and key:
            key = key[1:]
        if key not in self.cache:
            # Interpolate with shorter histories, retaining mass for unseen terms.
            probs = [1 / len(self.alphabet)] * len(self.alphabet)
            for n in range(len(key)+1):
                row = self.counts.get(key[len(key)-n:], {})
                mass = sum(row.values()) + 5
                probs = [(row.get(c,0) + 5*p)/mass for c,p in zip(self.alphabet,probs)]
            self.cache[key] = tuple((p*8)**self.weight for p in probs)
        return self.cache[key]


def fit_words(lines):
    """Word frequency and transitions, without retaining transcript order."""
    unigrams = Counter()
    pairs = defaultdict(Counter)
    for line in lines:
        tokens = line.lower().split()
        unigrams.update(tokens)
        for a,b in zip(tokens,tokens[1:]):
            pairs[a][b] += 1
    return dict(words=dict(unigrams), pairs={k:dict(v) for k,v in pairs.items()})


class WordPrior:
    """Interpolate an open character model with word-prefix probabilities."""
    def __init__(self, history, alphabet, lexicon, weight=.85, scale=8., unseen=1.):
        self.char = Prior(history,alphabet,weight=1.)
        self.alphabet = alphabet
        self.weight = weight
        self.scale = scale
        self.unseen = unseen
        self.rows = defaultdict(Counter)
        self.pairs = lexicon['pairs']
        for word, count in lexicon['words'].items():
            for i,c in enumerate(word+' '):
                self.rows[word[:i]][c] += count
        self.cache = {}

    def factors(self,prefix):
        # Limit stored keys to aggregate training contexts. Arbitrary lecture text
        # and unrecognized words must never enter the persistent cache.
        history = (' '+prefix)[-self.char.order:]
        while history and history not in self.char.counts:
            history = history[1:]
        pieces = prefix.rsplit(' ',2)
        word = pieces[-1]
        previous = pieces[-2] if len(pieces)>1 else ''
        if previous not in self.pairs:
            previous = ''
        row = self.rows.get(word)
        key = (history, word if row else None, previous)
        if key in self.cache:
            return self.cache[key]
        char = self.char.factors(prefix)
        mass = sum(row.values()) if row else 0
        probs = [p/8 for p in char]
        if mass:
            for i,c in enumerate(self.alphabet):
                probs[i] = .88 * row[c]/mass + .12 * probs[i]
            # Condition the next symbol on the last word using training bigrams.
            if previous:
                following = self.pairs[previous]
                hits = Counter()
                for candidate,n in following.items():
                    if candidate.startswith(word):
                        hits[(candidate+' ')[len(word)]] += n
                total = sum(hits.values())
                if total:
                    for i,c in enumerate(self.alphabet):
                        probs[i] = (.55*probs[i] + .45*(hits[c]+12*probs[i])/(total+12))
        # Apply once when leaving the word trie. Keep novel names possible.
        factors = tuple((p*self.scale)**self.weight *
                        (self.unseen if row and c not in row else 1.)
                        for c,p in zip(self.alphabet, probs))
        if len(self.cache)>=10000:
            self.cache.clear()
        self.cache[key] = factors
        return factors


def attach(model, saved):
    model.consensus = saved.get('consensus',False)
    model.views = saved.get('views',1)
    model.temperature = saved.get('temperature',1.)
    if model.views not in (1,3,5) or not .25 <= model.temperature <= 4:
        raise ValueError('Invalid speech profile')
    if 'lexicon' in saved:
        model.prior = WordPrior(saved['history'],model.alphabet,saved['lexicon'],
                                **saved.get('decoding',{}))
    elif 'history' in saved:
        model.prior = Prior(saved['history'],model.alphabet)


if __name__ == '__main__':
    p = argparse.ArgumentParser()
    p.add_argument('train', type=Path)
    p.add_argument('model', type=Path)
    p.add_argument('out', type=Path)
    p.add_argument('--subject', type=Path)
    p.add_argument('--words', action='store_true')
    p.add_argument('--weight', type=float, default=.85)
    p.add_argument('--scale', type=float, default=8.)
    p.add_argument('--unseen', type=float, default=1.)
    a = p.parse_args()
    if not 0 < a.unseen <= 1 or not 0 < a.scale <= 100 or not 0 < a.weight <= 5:
        p.error('Invalid language model parameters')
    if a.out.exists():
        p.error('Choose a fresh output')
    if a.train.suffix == '.pt':
        data = torch.load(a.train,map_location='cpu',weights_only=True)
    else:
        from voice import rows
        data = rows(a.train)
    saved = torch.load(a.model,map_location='cpu',weights_only=True)
    lines = [text for _,text in data]
    if a.subject:
        lines.extend(a.subject.read_text(encoding='utf8').splitlines())
    saved['history'] = fit(lines)
    saved.pop('lexicon', None)
    saved.pop('decoding', None)
    if a.words:
        saved['lexicon'] = fit_words(lines)
        saved['decoding'] = dict(weight=a.weight,scale=a.scale,unseen=a.unseen)
    torch.save(saved,a.out)
