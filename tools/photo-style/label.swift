// 给 AI 生成的商品图右下角加一行半透明小字「AI 生成」。《人工智能生成合成内容标识办法》要求公开发布的
// AI 生成图带显式标识；owner 定了加不加，就用对应版本。原图不动，另存一份带「-标识」后缀的副本。
// 用法：label <输入.jpg> <输出.jpg> [文字=AI 生成] [字高=22] [透明度=0.6]
//   字高按 1080 边长算（中文方块字的字高≈字号），别的尺寸等比缩放；贴右下角，四边留 24px；带一层淡黑投影，
//   浅色图上也看得清。生成版主体居中占 70%，角上是空的，不挡主体。coaster.js --label 会批量跑。
import AppKit
import CoreText
import Foundation
import ImageIO

func fail(_ msg: String) -> Never {
    FileHandle.standardError.write((msg + "\n").data(using: .utf8)!)
    exit(1)
}

func loadImage(_ path: String) -> CGImage {
    guard let src = CGImageSourceCreateWithURL(URL(fileURLWithPath: path) as CFURL, nil),
          let img = CGImageSourceCreateImageAtIndex(src, 0, nil) else { fail("读不了图 \(path)") }
    return img
}

func encode(_ cg: CGImage, _ path: String, _ quality: Double) {
    let rep = NSBitmapImageRep(cgImage: cg)
    guard let d = rep.representation(using: .jpeg, properties: [.compressionFactor: quality]) else { fail("编码失败 \(path)") }
    do { try d.write(to: URL(fileURLWithPath: path)) } catch { fail("写不了 \(path)：\(error)") }
}

let args = CommandLine.arguments
guard args.count >= 3 else { fail("用法：label <输入.jpg> <输出.jpg> [文字] [字高] [透明度]") }
let src = loadImage(args[1])
let w = src.width, h = src.height
let text = args.count > 3 ? args[3] : "AI 生成"
let scale = CGFloat(max(w, h)) / 1080
let fontHeight = (args.count > 4 ? Double(args[4]) ?? 22 : 22) * scale
let alpha = args.count > 5 ? Double(args[5]) ?? 0.6 : 0.6
let margin = 24 * scale

let cs = CGColorSpace(name: CGColorSpace.sRGB)!
guard let ctx = CGContext(data: nil, width: w, height: h, bitsPerComponent: 8, bytesPerRow: w * 4, space: cs,
                          bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue) else { fail("建不了位图上下文") }
ctx.interpolationQuality = .high
ctx.draw(src, in: CGRect(x: 0, y: 0, width: w, height: h))

// 位图坐标左下原点：右下角 = x 贴右边、y 贴底边
let font = NSFont.systemFont(ofSize: fontHeight)
let attr: [NSAttributedString.Key: Any] = [.font: font, .foregroundColor: NSColor.white.withAlphaComponent(alpha)]
let line = CTLineCreateWithAttributedString(NSAttributedString(string: text, attributes: attr))
let bounds = CTLineGetBoundsWithOptions(line, [.useOpticalBounds])
let x = CGFloat(w) - margin - bounds.width
let y = margin + max(0, -bounds.minY) // 让字的最下沿离底边 margin
ctx.setShadow(offset: CGSize(width: 0, height: 0), blur: 4 * scale, color: CGColor(gray: 0, alpha: 0.7))
ctx.textPosition = CGPoint(x: x, y: y)
CTLineDraw(line, ctx)
ctx.setShadow(offset: .zero, blur: 0, color: nil)

encode(ctx.makeImage()!, args[2], 0.92)
print("ok \(args[2]) \(w)x\(h) 字高\(Int(fontHeight))px 「\(text)」alpha \(alpha)")
