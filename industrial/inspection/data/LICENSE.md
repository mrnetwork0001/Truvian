# DeepPCB tiles

The images in `tiles/` are 3 x 3 crops (cut with macOS `sips`; nothing else
changed) of 18 template and tested image pairs from DeepPCB,
https://github.com/tangsanli5201/DeepPCB, at commit
`08e98c4db5922613fb97176eb3d6497d48260cb1` (fetched 2026-12-01). The source
URLs, the SHA-256 of every source image and the labels of every tile are in
`manifest.json`. The labels come from the dataset's own annotation files.

From the DeepPCB README: the templates are "manually checked and cleaned", and
the authors "manually argument some artificial defects on each tested image
according to the PCB defect patterns".

DeepPCB is published under the MIT licence, reproduced here:

```
MIT License

Copyright (c) 2018 tangsanli5201

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
```
