# Licence of the benchmark sentences

`flores200-devtest-40.jsonl` is a sample of 40 sentences from the
**FLORES-200** devtest split (English, German, Spanish, Simplified Chinese and
Japanese), selected deterministically by
[`src/econ/build-workload.ts`](../../../src/econ/build-workload.ts) (every
24th devtest line whose English is 40 characters to 256 UTF-8 bytes). The
text is unchanged.

- Source: <https://dl.fbaipublicfiles.com/nllb/flores200_dataset.tar.gz>,
  downloaded 2026-11-30.
- Licence: **CC BY-SA 4.0**, as stated in the "Licenses" section of
  <https://github.com/facebookresearch/flores> ("FLORES-200: CC-BY-SA 4.0").
  This sample is redistributed under the same licence:
  <https://creativecommons.org/licenses/by-sa/4.0/>.
- Attribution: NLLB Team, Marta R. Costa-jussà, et al. "No Language Left
  Behind: Scaling Human-Centered Machine Translation." 2022.
  (FLORES-101: Goyal et al., 2022.) The FLORES repository notes that newer
  versions are maintained at <https://github.com/openlanguagedata/flores>.
