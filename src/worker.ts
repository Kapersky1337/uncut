import { align } from './align'
self.onmessage = ({ data }: { data: { source: Float32Array; clip: Float32Array } }) => {
  const { source, clip } = data
  const pieces = align(source, clip)
  self.postMessage({ pieces, source, clip }, { transfer: [source.buffer, clip.buffer] })
}
