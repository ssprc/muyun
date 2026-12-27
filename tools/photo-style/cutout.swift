// 商品图「主体保全」版：从照片里把杯垫抠出来，像素不动，放到黑底上统一光线。macOS 自带 Vision，零依赖。
// 用法（先用 swiftc -O cutout.swift -o <某处>/cutout 编一次，脚本模式每次编译要十几秒）：
//   cutout mask  <原片.jpg> <x> <y> <w> <h> <输出前缀>
//       裁出方框 → VNGenerateForegroundInstanceMaskRequest 抠前景 → 写 <前缀>-rgba.png（原像素 + alpha，裁到掩膜外接框）
//       和 <前缀>-mask.png（掩膜），stdout 打一行 JSON：掩膜外接框、前景像素、镂空（内部透明）像素和块数。
//       Vision 给的是实心剪影，镂空缝会被填上，要再用 carve 把缝挖出来。
//   cutout carve  <rgba.png> <输出.png> <"x,y x,y" 或 -> [核亮度=70] [开运算半径=3] [minArea=150] [maxHeightFrac=0.45] [亮度上限=100] [边缘屏障=40]
//       缝里露的是托盘，被杯垫壁挡住整条在阴影里；受光那条亮带是杯垫自己的内侧壁，要留。
//       自动找核：又暗（< 核亮度）又宽（开运算后还在）、不太高（沿主脉的深色木纹带贯通大半片，按高度剔掉）、不贴外轮廓（12 像素内不算）的块；
//       再加上手动种子点（rgba 图坐标，吸附到附近最暗像素）。从核向「暗、且不在 Sobel 强边缘上」的邻居生长——
//       缝两侧都是强边缘会截住它。调试图 <输出>-debug.jpg 挖掉的标品红、手动种子标绿。
//   cutout erase  <rgba.png> <输出.png> <x,y,w,h …>
//       Vision 偶尔把叶子凹口里的托盘也圈进前景，按片手写矩形强制透明（rgba 图坐标）。
//   cutout gray  <原片.jpg> <x> <y> <w> <h>
//       算这块区域的平均 RGB，stdout 打 "r g b"。用来拿原片里的灰色地面当白平衡参照。
//   cutout compose <rgba.png> <输出.jpg> [尺寸=1080] [占幅=0.7] [gr gg gb] [黑底灰度=10]
//       黑底、主体居中、淡阴影、柔和顶光渐变、轻微压高光、白平衡，存 jpeg。
import AppKit
import CoreGraphics
import CoreImage
import CoreText
import Foundation
import ImageIO
import Vision

func fail(_ msg: String) -> Never {
    FileHandle.standardError.write((msg + "\n").data(using: .utf8)!)
    exit(1)
}

func loadImage(_ path: String) -> CGImage {
    guard let src = CGImageSourceCreateWithURL(URL(fileURLWithPath: path) as CFURL, nil),
          let img = CGImageSourceCreateImageAtIndex(src, 0, nil) else { fail("读不了图 \(path)") }
    return img
}

func encode(_ cg: CGImage, _ path: String, _ quality: Double?) {
    let rep = NSBitmapImageRep(cgImage: cg)
    let data: Data?
    if path.hasSuffix(".png") {
        data = rep.representation(using: .png, properties: [:])
    } else {
        data = rep.representation(using: .jpeg, properties: [.compressionFactor: quality ?? 0.92])
    }
    guard let d = data else { fail("编码失败 \(path)") }
    do { try d.write(to: URL(fileURLWithPath: path)) } catch { fail("写不了 \(path)：\(error)") }
}

// 8 位预乘 RGBA 位图上下文；内存里第 0 行是图的最底行
func rgbaContext(_ w: Int, _ h: Int) -> (CGContext, UnsafeMutablePointer<UInt8>) {
    let cs = CGColorSpace(name: CGColorSpace.sRGB)!
    guard let ctx = CGContext(data: nil, width: w, height: h, bitsPerComponent: 8, bytesPerRow: w * 4, space: cs,
                              bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue) else { fail("建不了位图上下文") }
    ctx.interpolationQuality = .high
    return (ctx, ctx.data!.assumingMemoryBound(to: UInt8.self))
}

// 画到指定大小的位图上（缩放用）
func resized(_ img: CGImage, _ w: Int, _ h: Int) -> CGImage {
    if img.width == w && img.height == h { return img }
    let (ctx, _) = rgbaContext(w, h)
    ctx.draw(img, in: CGRect(x: 0, y: 0, width: w, height: h))
    return ctx.makeImage()!
}

// 非预乘亮度 0–255
func lum(_ px: UnsafeMutablePointer<UInt8>, _ i: Int) -> Int {
    let a = max(1, Int(px[i * 4 + 3]))
    let r = Int(px[i * 4]) * 255 / a, g = Int(px[i * 4 + 1]) * 255 / a, b = Int(px[i * 4 + 2]) * 255 / a
    return (r * 299 + g * 587 + b * 114) / 1000
}

let args = CommandLine.arguments
guard args.count >= 3 else { fail("参数不对，看文件头的用法") }

switch args[1] {
case "gray":
    // 算一块区域的平均 RGB（原片左上角的灰色地面当白平衡参照）
    guard args.count >= 7, let rx = Int(args[3]), let ry = Int(args[4]), let rw = Int(args[5]), let rh = Int(args[6]) else { fail("gray 参数不对") }
    let img = loadImage(args[2])
    guard let crop = img.cropping(to: CGRect(x: rx, y: ry, width: rw, height: rh)) else { fail("裁不了参照区") }
    let (ctx, px) = rgbaContext(rw, rh)
    ctx.draw(crop, in: CGRect(x: 0, y: 0, width: rw, height: rh))
    var sr = 0.0, sg = 0.0, sb = 0.0
    for i in 0..<(rw * rh) {
        sr += Double(px[i * 4]); sg += Double(px[i * 4 + 1]); sb += Double(px[i * 4 + 2])
    }
    let n = Double(rw * rh)
    print(String(format: "%.1f %.1f %.1f", sr / n, sg / n, sb / n))

case "mask":
    guard args.count >= 8, let bx = Int(args[3]), let by = Int(args[4]), let bw = Int(args[5]), let bh = Int(args[6]) else { fail("mask 参数不对") }
    let prefix = args[7]
    let full = loadImage(args[2])
    guard let crop = full.cropping(to: CGRect(x: bx, y: by, width: bw, height: bh)) else { fail("裁不了方框") }
    let w = crop.width, h = crop.height

    let request = VNGenerateForegroundInstanceMaskRequest()
    let handler = VNImageRequestHandler(cgImage: crop, options: [:])
    do { try handler.perform([request]) } catch { fail("Vision 跑失败：\(error)") }
    guard let obs = request.results?.first as? VNInstanceMaskObservation else { fail("Vision 没给出掩膜") }

    // 通常是 1 个实例；多个就取像素最多的。
    // 掩膜缓冲区在本机（macOS 26）是 Float32 单通道（每像素 4 字节），老系统可能是 8 位，按每像素字节数分别读。
    var mask = [UInt8](repeating: 0, count: w * h)
    var bestCount = 0
    for inst in obs.allInstances {
        guard let pb = try? obs.generateScaledMaskForImage(forInstances: IndexSet(integer: inst), from: handler) else { continue }
        CVPixelBufferLockBaseAddress(pb, .readOnly)
        defer { CVPixelBufferUnlockBaseAddress(pb, .readOnly) }
        let mw = CVPixelBufferGetWidth(pb), mh = CVPixelBufferGetHeight(pb), bpr = CVPixelBufferGetBytesPerRow(pb)
        guard mw == w, mh == h else { continue }
        let fbase = CVPixelBufferGetBaseAddress(pb)!.assumingMemoryBound(to: Float32.self)
        let cbase = CVPixelBufferGetBaseAddress(pb)!.assumingMemoryBound(to: UInt8.self)
        let isFloat = bpr / mw >= 4
        var m = [UInt8](repeating: 0, count: w * h)
        var cnt = 0
        for y in 0..<h {
            for x in 0..<w {
                let v: Int = isFloat ? Int((fbase[y * (bpr / 4) + x] * 255).rounded()) : Int(cbase[y * bpr + x])
                let v8 = UInt8(max(0, min(255, v)))
                if v8 > 127 { cnt += 1 }
                m[(h - 1 - y) * w + x] = v8 // 掩膜首行是图顶，位图首行是图底，翻一下
            }
        }
        if cnt > bestCount { bestCount = cnt; mask = m }
    }
    guard bestCount > 0 else { fail("掩膜是空的") }

    // 原像素画进 RGBA，掩膜当 alpha（预乘）
    let (ctx, px) = rgbaContext(w, h)
    ctx.draw(crop, in: CGRect(x: 0, y: 0, width: w, height: h))
    for i in 0..<(w * h) {
        let a = Int(mask[i])
        if a == 0 {
            px[i * 4] = 0; px[i * 4 + 1] = 0; px[i * 4 + 2] = 0; px[i * 4 + 3] = 0
        } else if a < 255 {
            for c in 0..<3 { px[i * 4 + c] = UInt8(Int(px[i * 4 + c]) * a / 255) }
            px[i * 4 + 3] = UInt8(a)
        }
    }

    // 镂空检查：掩膜为 0 的像素里，从四边灌水灌不到的就是内部洞
    var outside = [Bool](repeating: false, count: w * h)
    var stack = [Int]()
    func push(_ i: Int) {
        guard mask[i] <= 127, !outside[i] else { return }
        outside[i] = true
        stack.append(i)
    }
    for x in 0..<w { push(x); push((h - 1) * w + x) }
    for y in 0..<h { push(y * w); push(y * w + w - 1) }
    while let i = stack.popLast() {
        let x = i % w, y = i / w
        if x > 0 { push(i - 1) }
        if x < w - 1 { push(i + 1) }
        if y > 0 { push(i - w) }
        if y < h - 1 { push(i + w) }
    }
    var holePx = 0
    var holes = [Bool](repeating: false, count: w * h)
    for i in 0..<(w * h) where mask[i] <= 127 && !outside[i] { holes[i] = true; holePx += 1 }
    // 数一下洞有几块，小于 40 像素的算噪点
    var bigHoleCount = 0
    var seen = [Bool](repeating: false, count: w * h)
    for i in 0..<(w * h) where holes[i] && !seen[i] {
        var st = [i]; seen[i] = true; var size = 0
        while let j = st.popLast() {
            size += 1
            let x = j % w, y = j / w
            for n in [x > 0 ? j - 1 : -1, x < w - 1 ? j + 1 : -1, y > 0 ? j - w : -1, y < h - 1 ? j + w : -1] where n >= 0 && holes[n] && !seen[n] {
                seen[n] = true
                st.append(n)
            }
        }
        if size >= 40 { bigHoleCount += 1 }
    }

    // 掩膜外接框（图坐标，左上为原点），留 4px 边
    var minX = w, minY = h, maxX = -1, maxY = -1
    for i in 0..<(w * h) where mask[i] > 127 {
        let x = i % w, y = i / w
        if x < minX { minX = x }; if x > maxX { maxX = x }
        if y < minY { minY = y }; if y > maxY { maxY = y }
    }
    let m = 4
    let bb = CGRect(x: max(0, minX - m), y: max(0, minY - m),
                    width: min(w, maxX + m) - max(0, minX - m), height: min(h, maxY + m) - max(0, minY - m))
    let rgba = ctx.makeImage()!.cropping(to: bb)!

    // 掩膜存成可见的灰度图
    let mc = CGContext(data: nil, width: Int(bb.width), height: Int(bb.height), bitsPerComponent: 8, bytesPerRow: Int(bb.width) * 4,
                       space: CGColorSpace(name: CGColorSpace.sRGB)!, bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue)!
    let mp2 = mc.data!.assumingMemoryBound(to: UInt8.self)
    let mw = Int(bb.width), mh = Int(bb.height)
    for y in 0..<mh {
        for x in 0..<mw {
            // 位图第 y 行是图底起第 y 行；掩膜第 (mh-1-y) 行（图顶起）
            let v = mask[(mh - 1 - y + Int(bb.minY)) * w + x + Int(bb.minX)]
            let i = (y * mw + x) * 4
            mp2[i] = v; mp2[i + 1] = v; mp2[i + 2] = v; mp2[i + 3] = 255
        }
    }
    encode(rgba, "\(prefix)-rgba.png", nil)
    encode(mc.makeImage()!, "\(prefix)-mask.png", nil)

    let stat: [String: Any] = [
        "box": [bx, by, bw, bh],
        "maskBox": [Int(bb.minX) + bx, Int(bb.minY) + by, Int(bb.width), Int(bb.height)],
        "fgPixels": bestCount,
        "holePixels": holePx,
        "bigHoleCount": bigHoleCount,
    ]
    let json = try! JSONSerialization.data(withJSONObject: stat, options: [])
    print(String(data: json, encoding: .utf8)!)

case "carve":
    // 用法：carve <rgba.png> <输出.png> <"x,y x,y" 或 -> [coreThr=70] [openR=3] [minArea=150] [maxHeightFrac=0.45] [thrMax=100] [edgeThr=40]
    //   自动找核：亮度 < coreThr、开运算后还剩、面积 ≥ minArea、高度 < maxHeightFrac×整片高、离外轮廓 6 像素以上 的连通块，
    //   再加上手动种子（吸附到附近最暗像素）；都当种子，向「亮度 < thrMax 且 Sobel 边缘 ≤ edgeThr」的邻居生长。
    //   调试图 <输出>-debug.jpg：挖掉的标品红，手动种子标绿。
    guard args.count >= 5 else { fail("carve 参数不对") }
    let src = loadImage(args[2])
    let w = src.width, h = src.height
    let (ctx, px) = rgbaContext(w, h)
    ctx.draw(src, in: CGRect(x: 0, y: 0, width: w, height: h))
    let coreThr = args.count > 5 ? (Int(args[5]) ?? 70) : 70
    let openR = args.count > 6 ? (Int(args[6]) ?? 3) : 3
    let minArea = args.count > 7 ? (Int(args[7]) ?? 150) : 150
    let maxHeightFrac = args.count > 8 ? (Double(args[8]) ?? 0.45) : 0.45
    let thrMax = args.count > 9 ? (Int(args[9]) ?? 100) : 100
    let edgeThr = args.count > 10 ? (Int(args[10]) ?? 40) : 40
    let snapR = 14
    let seeds = args[4] == "-" ? [(Int, Int)]() : args[4].split(separator: " ").compactMap { s -> (Int, Int)? in
        let p = s.split(separator: ",").compactMap { Int($0) }
        return p.count == 2 ? (p[0], p[1]) : nil
    }

    // 亮度图（图坐标：第 y 行从顶起）
    var L = [Int](repeating: 0, count: w * h)
    for y in 0..<h { for x in 0..<w { L[y * w + x] = lum(px, (h - 1 - y) * w + x) } }
    func opq(_ x: Int, _ y: Int) -> Bool { x >= 0 && y >= 0 && x < w && y < h && px[((h - 1 - y) * w + x) * 4 + 3] > 127 }
    // Sobel 边缘强度：缝两侧都是强边缘，当作屏障；木纹和噪点的边缘弱
    var edge = [Int](repeating: 0, count: w * h)
    for y in 1..<(h - 1) {
        for x in 1..<(w - 1) {
            let a = L[(y - 1) * w + x - 1], b = L[(y - 1) * w + x], c = L[(y - 1) * w + x + 1]
            let d = L[y * w + x - 1], f = L[y * w + x + 1]
            let g = L[(y + 1) * w + x - 1], hh = L[(y + 1) * w + x], k = L[(y + 1) * w + x + 1]
            let gx = (a + 2 * d + g) - (c + 2 * f + k), gy = (a + 2 * b + c) - (g + 2 * hh + k)
            edge[y * w + x] = abs(gx) + abs(gy)
        }
    }
    // 贴外轮廓 6 像素内的不透明像素是掩膜软边，不许进
    var nearEdge = [Bool](repeating: false, count: w * h)
    for y in 0..<h { for x in 0..<w where !opq(x, y) {
        for dy in -6...6 { for dx in -6...6 {
            let nx = x + dx, ny = y + dy
            if nx >= 0, ny >= 0, nx < w, ny < h { nearEdge[ny * w + nx] = true }
        } }
    } }
    // 倒角阴影带：从外轮廓向内只走暗像素（亮度 < coreThr+25），最多 45 像素深。
    // 受光一侧的倒角窄、背光一侧整条侧壁都在阴影里会很宽；缝和轮廓之间隔着受光的表面，洪水走不过去。
    var band = [Bool](repeating: false, count: w * h)
    var depth = [Int](repeating: -1, count: w * h)
    var q = [Int]()
    for y in 1..<(h - 1) { for x in 1..<(w - 1) where opq(x, y) {
        if !opq(x - 1, y) || !opq(x + 1, y) || !opq(x, y - 1) || !opq(x, y + 1) {
            let i = y * w + x
            depth[i] = 0; q.append(i)
        }
    } }
    var head = 0
    while head < q.count {
        let i = q[head]; head += 1
        let x = i % w, y = i / w
        for n in [x > 0 ? i - 1 : -1, x < w - 1 ? i + 1 : -1, y > 0 ? i - w : -1, y < h - 1 ? i + w : -1] where n >= 0 {
            if depth[n] >= 0 || !opq(n % w, n / w) || L[n] >= coreThr + 25 { continue }
            depth[n] = depth[i] + 1
            if depth[n] <= 45 { band[n] = true; q.append(n) }
        }
    }

    // 自动找核：暗 → 开运算去细线 → 连通块按面积 / 高度筛
    var cand = [Bool](repeating: false, count: w * h)
    for y in 1..<(h - 1) { for x in 1..<(w - 1) {
        let i = y * w + x
        if opq(x, y), !nearEdge[i], !band[i], L[i] < coreThr { cand[i] = true }
    } }
    if openR > 0 {
        let r = openR
        var eroded = [Bool](repeating: false, count: w * h)
        for y in r..<(h - r) {
            for x in r..<(w - r) {
                var ok = true
                for dy in -r...r {
                    for dx in -r...r where !cand[(y + dy) * w + x + dx] { ok = false }
                    if !ok { break }
                }
                eroded[y * w + x] = ok
            }
        }
        var opened = [Bool](repeating: false, count: w * h)
        for y in 0..<h {
            for x in 0..<w {
                var ok = false
                for dy in max(-r, -y)...min(r, h - 1 - y) {
                    for dx in max(-r, -x)...min(r, w - 1 - x) where eroded[(y + dy) * w + x + dx] { ok = true }
                    if ok { break }
                }
                opened[y * w + x] = ok
            }
        }
        cand = opened
    }
    var seedFlag = [Bool](repeating: false, count: w * h)
    var seen = [Bool](repeating: false, count: w * h)
    var cores = 0
    for i in 0..<(w * h) where cand[i] && !seen[i] {
        var st = [i], comp = [i]
        seen[i] = true
        while let j = st.popLast() {
            let x = j % w, y = j / w
            for n in [x > 0 ? j - 1 : -1, x < w - 1 ? j + 1 : -1, y > 0 ? j - w : -1, y < h - 1 ? j + w : -1] where n >= 0 && cand[n] && !seen[n] {
                seen[n] = true; st.append(n); comp.append(n)
            }
        }
        var minY = h, maxY = -1
        for j in comp { let y = j / w; if y < minY { minY = y }; if y > maxY { maxY = y } }
        if comp.count >= minArea, Double(maxY - minY) < maxHeightFrac * Double(h) {
            cores += 1
            for j in comp { seedFlag[j] = true }
        }
    }
    // 手动种子：吸附到附近最暗的可用像素
    var used = 0
    for (sx, sy) in seeds {
        var best = -1, bestL = 999
        for dy in -snapR...snapR {
            for dx in -snapR...snapR where dx * dx + dy * dy <= snapR * snapR {
                let x = sx + dx, y = sy + dy
                guard opq(x, y) else { continue }
                let i = y * w + x
                guard !nearEdge[i], !band[i] else { continue }
                if L[i] < bestL { bestL = L[i]; best = i }
            }
        }
        if best >= 0, bestL < thrMax { seedFlag[best] = true; used += 1 }
    }

    // 生长：暗、不在屏障上、不是倒角边
    var carvedFlag = [Bool](repeating: false, count: w * h)
    var st = [Int]()
    for i in 0..<(w * h) where seedFlag[i] { carvedFlag[i] = true; st.append(i) }
    while let i = st.popLast() {
        let x = i % w, y = i / w
        for n in [x > 0 ? i - 1 : -1, x < w - 1 ? i + 1 : -1, y > 0 ? i - w : -1, y < h - 1 ? i + w : -1] where n >= 0 {
            if carvedFlag[n] || !opq(n % w, n / w) || nearEdge[n] || band[n] || L[n] >= thrMax || edge[n] > edgeThr { continue }
            carvedFlag[n] = true
            st.append(n)
        }
    }
    var carved = 0
    for i in 0..<(w * h) where carvedFlag[i] {
        let j = (h - 1 - i / w) * w + i % w
        px[j * 4] = 0; px[j * 4 + 1] = 0; px[j * 4 + 2] = 0; px[j * 4 + 3] = 0
        carved += 1
    }
    encode(ctx.makeImage()!, args[3], nil)
    // 调试图：原图 + 挖掉的标品红 + 手动种子标绿
    let (dctx, dpx) = rgbaContext(w, h)
    dctx.draw(src, in: CGRect(x: 0, y: 0, width: w, height: h))
    for i in 0..<(w * h) where carvedFlag[i] {
        let j = ((h - 1 - i / w) * w + i % w) * 4
        dpx[j] = 255; dpx[j + 1] = 0; dpx[j + 2] = 255; dpx[j + 3] = 255
    }
    for (sx, sy) in seeds {
        for dy in -2...2 { for dx in -2...2 {
            let x = sx + dx, y = sy + dy
            guard x >= 0, y >= 0, x < w, y < h else { continue }
            let i = ((h - 1 - y) * w + x) * 4
            dpx[i] = 0; dpx[i + 1] = 255; dpx[i + 2] = 0; dpx[i + 3] = 255
        } }
    }
    encode(dctx.makeImage()!, args[3].replacingOccurrences(of: ".png", with: "-debug.jpg"), 0.85)
    print("{\"carved\":\(carved),\"cores\":\(cores),\"seeds\":\(seeds.count),\"seedsUsed\":\(used),\"coreThr\":\(coreThr),\"thrMax\":\(thrMax),\"edgeThr\":\(edgeThr)}")

case "erase":
    // 用法：erase <rgba.png> <输出.png> "<x,y x,y …>" ["<x,y x,y …>" …]
    //   每个参数是一个多边形（rgba 图坐标，左上原点，≥3 个点），填成透明。
    //   Vision 偶尔会把叶子凹口里露出的托盘、或背光一侧的影子也圈进前景，按片看 grid 图手写几个多边形擦掉。
    guard args.count >= 5 else { fail("erase 参数不对") }
    let src = loadImage(args[2])
    let w = src.width, h = src.height
    let (ctx, px) = rgbaContext(w, h)
    ctx.draw(src, in: CGRect(x: 0, y: 0, width: w, height: h))
    var transparentBefore = 0
    for i in 0..<(w * h) where px[i * 4 + 3] == 0 { transparentBefore += 1 }
    for spec in args[4...] {
        let pts = spec.split(separator: " ").compactMap { p -> (Int, Int)? in
            let v = p.split(separator: ",").compactMap { Int($0) }
            return v.count == 2 ? (v[0], v[1]) : nil
        }
        guard pts.count >= 3 else { continue }
        let path = CGMutablePath()
        path.move(to: CGPoint(x: pts[0].0, y: h - pts[0].1))
        for p in pts.dropFirst() { path.addLine(to: CGPoint(x: p.0, y: h - p.1)) }
        path.closeSubpath()
        ctx.addPath(path)
        ctx.setBlendMode(.clear)
        ctx.fillPath()
        ctx.setBlendMode(.normal)
    }
    var transparentAfter = 0
    for i in 0..<(w * h) where px[i * 4 + 3] == 0 { transparentAfter += 1 }
    encode(ctx.makeImage()!, args[3], nil)
    print("{\"erased\":\(transparentAfter - transparentBefore)}")

case "grid":
    // 用法：grid <rgba.png> <输出.jpg> ["<x,y x,y …>" …]  画 50 像素网格和坐标（左上原点），方便量擦除区；
    //   带多边形参数就把它画成半透明青色，先核对位置再用到 erase
    guard args.count >= 4 else { fail("grid 参数不对") }
    let src = loadImage(args[2])
    let w = src.width, h = src.height
    let (ctx, _) = rgbaContext(w, h)
    ctx.setFillColor(CGColor(red: 0.15, green: 0.15, blue: 0.15, alpha: 1))
    ctx.fill(CGRect(x: 0, y: 0, width: w, height: h))
    ctx.draw(src, in: CGRect(x: 0, y: 0, width: w, height: h))
    ctx.setStrokeColor(CGColor(red: 0, green: 1, blue: 1, alpha: 0.6))
    ctx.setLineWidth(0.5)
    for x in stride(from: 0, through: w, by: 50) { ctx.strokeLineSegments(between: [CGPoint(x: x, y: 0), CGPoint(x: x, y: h)]) }
    for y in stride(from: 0, through: h, by: 50) { ctx.strokeLineSegments(between: [CGPoint(x: 0, y: y), CGPoint(x: w, y: y)]) }
    let attr: [NSAttributedString.Key: Any] = [.font: NSFont.systemFont(ofSize: 12), .foregroundColor: NSColor.yellow]
    func label(_ s: String, _ x: CGFloat, _ yTop: CGFloat) {
        let line = CTLineCreateWithAttributedString(NSAttributedString(string: s, attributes: attr))
        ctx.textPosition = CGPoint(x: x + 2, y: CGFloat(h) - yTop - 15) // 位图坐标左下原点，翻一下
        CTLineDraw(line, ctx)
    }
    for x in stride(from: 0, through: w, by: 100) { label("\(x)", CGFloat(x), 0) }
    for y in stride(from: 100, through: h, by: 100) { label("\(y)", 0, CGFloat(y)) }
    // 可选：把要擦的多边形也画出来（半透明青色 + 描边），先在图上核对再应用到 erase
    for spec in args[4...] {
        let pts = spec.split(separator: " ").compactMap { p -> (Int, Int)? in
            let v = p.split(separator: ",").compactMap { Int($0) }
            return v.count == 2 ? (v[0], v[1]) : nil
        }
        guard pts.count >= 3 else { continue }
        let path = CGMutablePath()
        path.move(to: CGPoint(x: pts[0].0, y: h - pts[0].1))
        for p in pts.dropFirst() { path.addLine(to: CGPoint(x: p.0, y: h - p.1)) }
        path.closeSubpath()
        ctx.addPath(path)
        ctx.setFillColor(CGColor(red: 0, green: 1, blue: 1, alpha: 0.35))
        ctx.fillPath()
        ctx.addPath(path)
        ctx.setStrokeColor(CGColor(red: 0, green: 1, blue: 1, alpha: 1))
        ctx.setLineWidth(2)
        ctx.strokePath()
    }
    encode(ctx.makeImage()!, args[3], 0.85)
    print("ok \(w)x\(h)")

case "compose":
    guard args.count >= 4 else { fail("compose 参数不对") }
    let subject = loadImage(args[2])
    let outPath = args[3]
    let W = args.count > 4 ? (Int(args[4]) ?? 1080) : 1080
    let fill = args.count > 5 ? (Double(args[5]) ?? 0.7) : 0.7
    var gains = (1.0, 1.0, 1.0)
    if args.count > 8, let gr = Double(args[6]), let gg = Double(args[7]), let gb = Double(args[8]) { gains = (gr, gg, gb) }
    let bgLevel = args.count > 9 ? (Double(args[9]) ?? 10) : 10

    let scale = Double(W) * fill / Double(max(subject.width, subject.height))
    let sw = Int((Double(subject.width) * scale).rounded()), sh = Int((Double(subject.height) * scale).rounded())
    let small = resized(subject, sw, sh)
    let tx = (W - sw) / 2, ty = (W - sh) / 2

    let (ctx, px) = rgbaContext(W, W)
    ctx.setFillColor(CGColor(red: bgLevel / 255, green: bgLevel / 255, blue: bgLevel / 255, alpha: 1))
    ctx.fill(CGRect(x: 0, y: 0, width: W, height: W))

    // 淡阴影：主体的 alpha 当形状，涂黑、高斯模糊、往下挪一点，半透明叠在黑底上
    let ciCtx = CIContext()
    let sil = CIImage(cgImage: small).applyingFilter("CIColorMatrix", parameters: [
        "inputRVector": CIVector(x: 0, y: 0, z: 0, w: 0),
        "inputGVector": CIVector(x: 0, y: 0, z: 0, w: 0),
        "inputBVector": CIVector(x: 0, y: 0, z: 0, w: 0),
        "inputAVector": CIVector(x: 0, y: 0, z: 0, w: 1),
    ]).transformed(by: CGAffineTransform(translationX: CGFloat(tx), y: CGFloat(ty)))
    let shadow = sil.applyingFilter("CIGaussianBlur", parameters: [kCIInputRadiusKey: Double(W) * 0.016])
        .transformed(by: CGAffineTransform(translationX: 0, y: -Double(W) * 0.014))
    let full = CGRect(x: 0, y: 0, width: W, height: W)
    if let shadowCG = ciCtx.createCGImage(shadow, from: full) {
        ctx.setAlpha(0.6)
        ctx.draw(shadowCG, in: full)
        ctx.setAlpha(1)
    }
    ctx.draw(small, in: CGRect(x: tx, y: ty, width: sw, height: sh))

    // 温和校正：白平衡增益、压高光（软膝）、顶光渐变（顶亮 6%、底暗 6%）。都在主体的非预乘颜色上做，再预乘回去
    for y in 0..<W {
        let t = Double(y) / Double(W - 1) // 位图第 0 行是底：t=1 在底
        let light = 0.94 + 0.12 * t
        for x in 0..<W {
            let i = (y * W + x) * 4
            let a = Int(px[i + 3])
            guard a > 0 else { continue }
            var v = [Double(px[i]), Double(px[i + 1]), Double(px[i + 2])].map { $0 * 255.0 / Double(a) }
            v[0] *= gains.0; v[1] *= gains.1; v[2] *= gains.2
            for c in 0..<3 {
                if v[c] > 215 { v[c] = 215 + (v[c] - 215) * 0.5 } // 轻微压高光
                v[c] *= light
            }
            for c in 0..<3 {
                px[i + c] = UInt8(max(0, min(255, (v[c] * Double(a) / 255.0).rounded())))
            }
        }
    }
    encode(ctx.makeImage()!, outPath, 0.92)
    print("ok \(outPath) \(W)x\(W) subject \(sw)x\(sh)")

default:
    fail("不认识的子命令 \(args[1])，看文件头的用法")
}
