# Reference extraction quality

Generated 2026-12-02 by `npm run refs:check` from the text extracted on the owner's Mac. Page numbers are PDF page numbers.

| Book | Pages | Read by OCR | No text | Much shorter than neighbours | Noisy (>35% junk tokens) |
|---|---|---|---|---|---|
| Harrison's 2025, Part 6 | 358 | 0 | 1 | 9 | 1 |
| Braunwald's Heart Disease, 12th ed. | 1227 | 59 | 2 | 115 | 1 |
| Toronto Notes 2023 | 1584 | 3 | 0 | 14 | 1 |

"Much shorter than neighbours" pages are worth a look in the PDF: they are usually full-page figures or tables, which text extraction cannot capture.

## Pages to look at

### Harrison's 2025, Part 6

- No text: 358
- Much shorter than neighbours: 81, 105, 115, 122, 133, 185, 194, 256, 358
- Noisy: 133

### Braunwald's Heart Disease, 12th ed.

- No text: 21, 1177
- Much shorter than neighbours: 5, 21, 39, 104, 140, 143, 145, 169, 172, 242, 243, 249, 261, 268, 270, 272, 276, 278, 284, 288, 300, 305, 312, 316, 322, 324, 329, 333, 335, 337, 340, 356, 371, 384, 387, 396, 398, 431, 433, 454, 461, 463, 471, 473, 480, 486, 500, 506, 508, 517, 522, 524, 527, 562, 570, 578, 582, 585, 588, 592 … (+55)
- Noisy: 104

### Toronto Notes 2023

- No text: none
- Much shorter than neighbours: 1, 2, 154, 171, 190, 313, 567, 765, 772, 895, 1190, 1291, 1411, 1571
- Noisy: 758

