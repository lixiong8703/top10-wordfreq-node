# Fastest Top-10 Word Frequency Sprint in Node

[![make.fun](https://make.fun/badge/u-bryanphan-fastest-top-10-word-frequency-sprint-in-b36d0636.svg)](https://make.fun/c/u-bryanphan-fastest-top-10-word-frequency-sprint-in-b36d0636)
[![rank](https://make.fun/badge/u-bryanphan-fastest-top-10-word-frequency-sprint-in-b36d0636/lixiong8703/top10-wordfreq-node/rank.svg)](https://make.fun/c/u-bryanphan-fastest-top-10-word-frequency-sprint-in-b36d0636)
[![reward](https://make.fun/badge/u-bryanphan-fastest-top-10-word-frequency-sprint-in-b36d0636/lixiong8703/top10-wordfreq-node/reward.svg)](https://make.fun/c/u-bryanphan-fastest-top-10-word-frequency-sprint-in-b36d0636)

Entry for the make.fun bounty "Fastest Top-10 Word Frequency Sprint in Node":
read the single `/input/<id>.in` file (lowercase a-z words separated by
whitespace), write the 10 most frequent words to `/output/<id>.out`, one per
line as `<word> <count>`, count descending, ties lexicographically ascending.
`MAKEFUN_INPUT_DIR` / `MAKEFUN_OUTPUT_DIR` override the directories when set
(grade-local process driver).

## Approach

`main.ts` (plain JavaScript, Node 22 standard library only) makes one pass over
the input bytes with a custom open-addressing hash table:

- Words of up to 10 letters are packed exactly into a single number
  (5 bits per letter plus a leading marker, under 2^51), so equality of the
  packed key is equality of the word — no string allocation per occurrence.
- Longer words are hashed during the scan and, on a hash-and-length match,
  compared byte for byte against the stored first occurrence, so crafted
  32-bit hash collisions cannot merge distinct words and words up to any
  length are counted whole.
- Counts live in a `Uint32Array`, so counts past 65,535 are exact, and the
  word `constructor` is just another key.
- The top 10 are selected by a partial scan over distinct words only
  (count first, lexicographic byte comparison only on ties), never a full sort.

## Run

```sh
node main.ts   # reads /input/<id>.in, writes /output/<id>.out
```
