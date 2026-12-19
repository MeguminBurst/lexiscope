import { index, type Split, type Source } from './engine.ts'
self.onmessage = ({ data }: { data: { source: Source[]; mode: Split } }) => {
  try {
    self.postMessage({ catalog: index(data.source, data.mode) })
  } catch (error) {
    self.postMessage({ error: (error as Error).message })
  }
}
