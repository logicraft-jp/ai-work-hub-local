import AppKit
let folder = URL(fileURLWithPath: CommandLine.arguments[1])
for side in [16,32,128,256,512] {
 for scale in [1,2] {
  let n = side * scale
  let rep = NSBitmapImageRep(bitmapDataPlanes:nil, pixelsWide:n, pixelsHigh:n,bitsPerSample:8,samplesPerPixel:4,hasAlpha:true,isPlanar:false,colorSpaceName:.deviceRGB,bytesPerRow:0,bitsPerPixel:0)!
  NSGraphicsContext.saveGraphicsState()
  NSGraphicsContext.current = NSGraphicsContext(bitmapImageRep:rep)
  let transform = NSAffineTransform()
  transform.scale(by: CGFloat(n)/1024); transform.concat()
  func rect(_ x:CGFloat,_ y:CGFloat,_ w:CGFloat,_ h:CGFloat,_ r:CGFloat,_ c:NSColor){
   c.setFill()
   NSBezierPath(roundedRect:NSRect(x:x,y:y,width:w,height:h),xRadius:r,yRadius:r).fill()
  }
  let bg=NSBezierPath(roundedRect:NSRect(x:92,y:92,width:840,height:840),xRadius:191,yRadius:191)
  NSGradient(starting:NSColor(srgbRed:0.39,green:0.47,blue:0.88,alpha:1),ending:NSColor(srgbRed:0.18,green:0.22,blue:0.6,alpha:1))!.draw(in:bg,angle:255)
  rect(255,265,117,494,48,.white)
  rect(439,552,327,207,49,.white)
  rect(439,265,327,215,50,NSColor(white:1,alpha:0.6))
  rect(517,347,171,46,23,NSColor(srgbRed:0.24,green:0.29,blue:0.68,alpha:1))
  NSGraphicsContext.restoreGraphicsState()
  let name = "icon_\(side)x\(side)" + (scale==2 ? "@2x" : "") + ".png"
  try rep.representation(using:.png,properties:[:])!.write(to:folder.appendingPathComponent(name))
 }
}
