// Input track rows describe the camera in view.metal. Segment fields are tab separated.
import AVFoundation
import Metal
import Foundation
let args=CommandLine.arguments
let here=ProcessInfo.processInfo.environment["SKI_TOOLS"]!
let fps=Int32(args[8])!, tick=Int64(args[9])!
let dev=MTLCreateSystemDefaultDevice()!
let q=dev.makeCommandQueue()!
let lib=try dev.makeLibrary(source: String(contentsOfFile:here+"/view.metal"), options:nil)
let pipe=try dev.makeComputePipelineState(function:lib.makeFunction(name:"view")!)
var cache:CVMetalTextureCache?
CVMetalTextureCacheCreate(nil,nil,dev,nil,&cache)
func texture(_ img:CVPixelBuffer,_ fmt:MTLPixelFormat,_ plane:Int)->CVMetalTexture {
 var ref:CVMetalTexture?
 let w=CVPixelBufferGetWidth(img), h=CVPixelBufferGetHeight(img)
 let err=CVMetalTextureCacheCreateTextureFromImage(nil,cache!,img,nil,fmt,w>>plane,h>>plane,plane,&ref)
 if err != 0 {fatalError("Metal \(err)")}
 return ref!
}
struct Segment{let path:String;let first:Int64;let step:Int;let count:Int}
let plan=try String(contentsOfFile:args[1]).split(separator:"\n").map{line->Segment in
 let p=line.split(separator:"\t").map(String.init)
 return Segment(path:p[0],first:Int64(p[1])!,step:Int(p[2])!,count:Int(p[3])!)
}
let data=try Data(contentsOf:URL(fileURLWithPath:args[2]))
let stride=80
let total=data.count/stride
precondition(total==plan.reduce(0){$0+$1.count},"track length does not match plan")
let dest=URL(fileURLWithPath:args[3])
let W=Int(args[4])!,H=Int(args[5])!
let mbps=Double(args[6])!
var globals:[Float]=[Float(W),Float(H),Float(args[7])!,0,0,0,4,4]
func load(_ path:String?,_ w:Int,_ h:Int)->MTLTexture {
 let t=dev.makeTexture(descriptor:MTLTextureDescriptor.texture2DDescriptor(pixelFormat:.rgba8Unorm,width:w,height:h,mipmapped:false))!
 if let path=path {
  let pixels=try! Data(contentsOf:URL(fileURLWithPath:path))
  precondition(pixels.count==w*h*4,"overlay size")
  pixels.withUnsafeBytes{t.replace(region:MTLRegionMake2D(0,0,w,h),mipmapLevel:0,withBytes:$0.baseAddress!,bytesPerRow:w*4)}
 }
 return t
}
var hud=load(nil,4,4),route=load(nil,4,4)
if args.count>15 {
 let hw=Int(args[12])!,hh=Int(args[13])!
 globals[4]=Float(args[14])!;globals[5]=Float(args[15])!;globals[6]=Float(hw);globals[7]=Float(hh)
 hud=load(args[10],hw,hh);route=load(args[11],hw,hh)
}
let writer=try AVAssetWriter(outputURL:dest,fileType:.mp4)
let input=AVAssetWriterInput(mediaType:.video,outputSettings:[AVVideoCodecKey:AVVideoCodecType.h264,AVVideoWidthKey:W,AVVideoHeightKey:H, AVVideoColorPropertiesKey:[AVVideoColorPrimariesKey:AVVideoColorPrimaries_ITU_R_709_2,AVVideoTransferFunctionKey:AVVideoTransferFunction_ITU_R_709_2,AVVideoYCbCrMatrixKey:AVVideoYCbCrMatrix_ITU_R_709_2],AVVideoCompressionPropertiesKey:[AVVideoAverageBitRateKey:Int(mbps*1e6),AVVideoMaxKeyFrameIntervalKey:30,AVVideoAllowFrameReorderingKey:true,AVVideoExpectedSourceFrameRateKey:Double(fps)/Double(tick),AVVideoProfileLevelKey:AVVideoProfileLevelH264HighAutoLevel]])
let adaptor=AVAssetWriterInputPixelBufferAdaptor(assetWriterInput:input,sourcePixelBufferAttributes:[kCVPixelBufferPixelFormatTypeKey as String:kCVPixelFormatType_32BGRA,kCVPixelBufferWidthKey as String:W,kCVPixelBufferHeightKey as String:H,kCVPixelBufferMetalCompatibilityKey as String:true,kCVPixelBufferIOSurfacePropertiesKey as String:[:]])
input.mediaTimeScale=fps
writer.add(input)
guard writer.startWriting() else {fatalError("Cannot start writer")};writer.startSession(atSourceTime:.zero)
let start=Date()
var j=0
for seg in plan {
 let clock=fps*Int32(seg.step)
 let source=AVURLAsset(url:URL(fileURLWithPath:seg.path))
 let reader=try AVAssetReader(asset:source)
 let outs=source.tracks(withMediaType:.video).map{tr -> AVAssetReaderTrackOutput in
  let o=AVAssetReaderTrackOutput(track:tr,outputSettings:[kCVPixelBufferPixelFormatTypeKey as String:kCVPixelFormatType_420YpCbCr8BiPlanarFullRange,kCVPixelBufferMetalCompatibilityKey as String:true,kCVPixelBufferIOSurfacePropertiesKey as String:[:] ])
  o.alwaysCopiesSampleData=false;reader.add(o);return o
 }
 reader.timeRange=CMTimeRange(start:CMTime(value:seg.first*tick,timescale:clock),duration:CMTime(value:Int64(seg.count*seg.step+4)*tick,timescale:clock))
 guard reader.startReading() else {fatalError("Cannot start reader")}
 for n in 0..<seg.count {
  autoreleasepool {
   let want=Double(seg.first+Int64(n*seg.step))*Double(tick)/Double(clock)
   var tex=outs.flatMap{o->[CVMetalTexture] in
    while true {
     guard let buf=o.copyNextSampleBuffer() else { fatalError("no decode \(j) \(String(describing:reader.error))") }
     let pts=CMSampleBufferGetPresentationTimeStamp(buf).seconds
     if pts < want-0.004 { continue }                       // frame-exact: skip to the wanted native frame
     if pts > want+0.004 { fatalError("frame \(j): wanted \(want) got \(pts)") }
     let im=CMSampleBufferGetImageBuffer(buf)!
     return [texture(im,.r8Unorm,0),texture(im,.rg8Unorm,1)]
    }
   }
   if tex.count==2 { tex += tex; globals[3]=1 } else { globals[3]=0 }
   var out:CVPixelBuffer?
   CVPixelBufferPoolCreatePixelBuffer(nil,adaptor.pixelBufferPool!,&out)
   let target=texture(out!,.bgra8Unorm,0)
   let cb=q.makeCommandBuffer()!,enc=cb.makeComputeCommandEncoder()!
   enc.setComputePipelineState(pipe);enc.setTexture(hud,index:5);enc.setTexture(route,index:6)
   for (i,s) in (tex+[target]).enumerated() {enc.setTexture(CVMetalTextureGetTexture(s),index:i)}
   data.withUnsafeBytes{p in enc.setBytes(p.baseAddress!.advanced(by:j*stride),length:stride,index:0)}
   globals.withUnsafeBytes{p in enc.setBytes(p.baseAddress!,length:32,index:1)}
   enc.dispatchThreads(MTLSize(width:W,height:H,depth:1),threadsPerThreadgroup:MTLSize(width:16,height:16,depth:1))
   enc.endEncoding();cb.commit();cb.waitUntilCompleted()
   while !input.isReadyForMoreMediaData && writer.status == .writing {usleep(1000)}
   if !adaptor.append(out!,withPresentationTime:CMTime(value:Int64(j)*tick,timescale:fps)){fatalError("write error \(String(describing:writer.error))")}
  }
  j+=1
  if j%1800==0 {print("frames",j,Date().timeIntervalSince(start));fflush(stdout)}
 }
 reader.cancelReading()
}
input.markAsFinished();writer.endSession(atSourceTime:CMTime(value:Int64(j)*tick,timescale:fps));let sem=DispatchSemaphore(value:0);writer.finishWriting{sem.signal()};sem.wait()
print("rendered",j,"in",Date().timeIntervalSince(start),writer.status.rawValue)

if writer.status != .completed {fatalError("Export failed: \(String(describing:writer.error))")}
