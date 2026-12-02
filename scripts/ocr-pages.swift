// OCR selected pages of a scanned PDF with macOS's built-in Vision text recognition (no installs).
// Called by scripts/extract-references.mjs; usage:
//   swift scripts/ocr-pages.swift <input.pdf> <pages, comma-separated, 1-based> <output.json>
// Writes {"<page>": "<text>", ...}. Runs locally only.
import AppKit
import Foundation
import PDFKit
import Vision

func fail(_ message: String) -> Never {
    FileHandle.standardError.write((message + "\n").data(using: .utf8)!)
    exit(1)
}

let args = CommandLine.arguments
guard args.count == 4 else { fail("usage: ocr-pages.swift <input.pdf> <pages> <output.json>") }
guard let doc = PDFDocument(url: URL(fileURLWithPath: args[1])) else { fail("Cannot open \(args[1])") }
let pages = args[2].split(separator: ",").compactMap { Int($0) }.filter { $0 >= 1 && $0 <= doc.pageCount }

/// Order recognised lines for reading: top to bottom, or left column then right column on two-column pages.
func readingOrder(_ obs: [VNRecognizedTextObservation]) -> [VNRecognizedTextObservation] {
    let topDown: (VNRecognizedTextObservation, VNRecognizedTextObservation) -> Bool = {
        $0.boundingBox.maxY > $1.boundingBox.maxY // Vision's origin is bottom-left
    }
    let left = obs.filter { $0.boundingBox.maxX < 0.52 }
    let right = obs.filter { $0.boundingBox.minX > 0.48 }
    let twoColumns = obs.count >= 8 && Double(left.count + right.count) >= 0.6 * Double(obs.count) && !left.isEmpty && !right.isEmpty
    if !twoColumns { return obs.sorted(by: topDown) }
    let spanning = obs.filter { $0.boundingBox.maxX >= 0.52 && $0.boundingBox.minX <= 0.48 }
    return spanning.sorted(by: topDown) + left.sorted(by: topDown) + right.sorted(by: topDown)
}

var result: [String: String] = [:]
let started = Date()
for (index, number) in pages.enumerated() {
    autoreleasepool {
        guard let page = doc.page(at: number - 1) else { return }
        // Render at about 2400 px on the long side (thumbnail handles page rotation and keeps the aspect ratio).
        let image = page.thumbnail(of: NSSize(width: 2400, height: 2400), for: .mediaBox)
        guard let cg = image.cgImage(forProposedRect: nil, context: nil, hints: nil) else { return }
        let request = VNRecognizeTextRequest()
        request.recognitionLevel = .accurate
        request.usesLanguageCorrection = true
        request.recognitionLanguages = ["en-US", "fr-FR"]
        do {
            try VNImageRequestHandler(cgImage: cg, options: [:]).perform([request])
        } catch {
            FileHandle.standardError.write("  page \(number): \(error.localizedDescription)\n".data(using: .utf8)!)
            return
        }
        let lines = readingOrder((request.results as? [VNRecognizedTextObservation]) ?? []).compactMap { $0.topCandidates(1).first?.string }
        result[String(number)] = lines.joined(separator: "\n")
    }
    if (index + 1) % 10 == 0 || index + 1 == pages.count {
        let elapsed = Date().timeIntervalSince(started)
        let remaining = elapsed / Double(index + 1) * Double(pages.count - index - 1)
        FileHandle.standardError.write(String(format: "    OCR %ld/%ld pages (about %.0f min left)\n", index + 1, pages.count, remaining / 60).data(using: .utf8)!)
    }
}

do {
    let data = try JSONSerialization.data(withJSONObject: result)
    try data.write(to: URL(fileURLWithPath: args[3]))
} catch {
    fail("Cannot write \(args[3]): \(error.localizedDescription)")
}
