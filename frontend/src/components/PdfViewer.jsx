import { useEffect, useRef, useState } from 'react'
import * as pdfjsLib from 'pdfjs-dist'
import workerSrc from 'pdfjs-dist/build/pdf.worker.min.mjs?url'
import { ChevronLeft, ChevronRight, Minus, Plus } from 'lucide-react'

pdfjsLib.GlobalWorkerOptions.workerSrc = workerSrc

function PdfCanvas({ pdf, pageNumber, scale = 1, orientation = 'preserve', className = '' }) {
  const canvasRef = useRef(null)

  useEffect(() => {
    let cancelled = false

    async function renderPage() {
      if (!pdf || !canvasRef.current) return
      const page = await pdf.getPage(pageNumber)
      if (cancelled) return

      const base = page.getViewport({ scale })
      let rotation = 0
      if (orientation === 'portrait' && base.width > base.height) rotation = 90
      if (orientation === 'landscape' && base.height > base.width) rotation = 90
      const viewport = page.getViewport({ scale, rotation })

      const canvas = canvasRef.current
      const context = canvas.getContext('2d')
      const outputScale = window.devicePixelRatio || 1
      canvas.width = Math.floor(viewport.width * outputScale)
      canvas.height = Math.floor(viewport.height * outputScale)
      canvas.style.width = `${Math.floor(viewport.width)}px`
      canvas.style.height = `${Math.floor(viewport.height)}px`

      await page.render({
        canvas,
        canvasContext: context,
        viewport,
        transform: outputScale !== 1 ? [outputScale, 0, 0, outputScale, 0, 0] : null,
      }).promise
    }

    renderPage()
    return () => { cancelled = true }
  }, [pdf, pageNumber, scale, orientation])

  return <canvas ref={canvasRef} className={className} />
}

export default function PdfViewer({ pdf, orientation }) {
  const previewRef = useRef(null)
  const [pageNumber, setPageNumber] = useState(1)
  const [zoom, setZoom] = useState(1)
  const [previewWidth, setPreviewWidth] = useState(0)
  const [pageLayout, setPageLayout] = useState(null)
  const totalPages = pdf?.numPages || 0

  useEffect(() => {
    if (!previewRef.current) return undefined
    const observer = new ResizeObserver(([entry]) => {
      setPreviewWidth(entry.contentRect.width)
    })
    observer.observe(previewRef.current)
    return () => observer.disconnect()
  }, [])

  useEffect(() => {
    let active = true
    pdf.getPage(pageNumber).then((page) => {
      if (!active) return
      const base = page.getViewport({ scale: 1 })
      const rotation = orientation === 'portrait' && base.width > base.height ||
        orientation === 'landscape' && base.height > base.width
        ? 90
        : 0
      const viewport = page.getViewport({ scale: 1, rotation })
      setPageLayout({
        pdf,
        pageNumber,
        orientation,
        width: viewport.width,
        height: viewport.height,
      })
    })
    return () => { active = false }
  }, [pdf, pageNumber, orientation])

  const pageSize = pageLayout?.pdf === pdf &&
    pageLayout.pageNumber === pageNumber &&
    pageLayout.orientation === orientation
    ? pageLayout
    : null
  const fitScale = pageSize && previewWidth
    ? Math.min(1, previewWidth / pageSize.width)
    : 1
  const renderScale = fitScale * zoom

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="flex items-center justify-between border-b border-slate-200 px-4 py-3">
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setPageNumber((page) => Math.max(1, page - 1))}
            disabled={pageNumber <= 1}
            className="grid h-9 w-9 place-items-center rounded-lg border border-slate-200 bg-white text-slate-600 disabled:opacity-40"
            aria-label="Previous page"
          >
            <ChevronLeft size={18} />
          </button>
          <span className="min-w-20 text-center text-sm font-semibold text-slate-700">
            {pageNumber} / {totalPages}
          </span>
          <button
            type="button"
            onClick={() => setPageNumber((page) => Math.min(totalPages, page + 1))}
            disabled={pageNumber >= totalPages}
            className="grid h-9 w-9 place-items-center rounded-lg border border-slate-200 bg-white text-slate-600 disabled:opacity-40"
            aria-label="Next page"
          >
            <ChevronRight size={18} />
          </button>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setZoom((value) => Math.max(0.6, value - 0.2))}
            disabled={zoom <= 0.6}
            className="grid h-9 w-9 place-items-center rounded-lg border border-slate-200 bg-white disabled:opacity-40"
            aria-label="Zoom out"
          >
            <Minus size={16} />
          </button>
          <button
            type="button"
            onClick={() => setZoom(1)}
            className="w-14 text-center text-xs font-semibold text-blue-700"
            aria-label="Fit page to width"
            title="Fit page to width"
          >
            {zoom === 1 ? 'Fit' : `${Math.round(zoom * 100)}%`}
          </button>
          <button
            type="button"
            onClick={() => setZoom((value) => Math.min(2, value + 0.2))}
            disabled={zoom >= 2}
            className="grid h-9 w-9 place-items-center rounded-lg border border-slate-200 bg-white disabled:opacity-40"
            aria-label="Zoom in"
          >
            <Plus size={16} />
          </button>
        </div>
      </div>

      <div ref={previewRef} className="min-h-[420px] flex-1 overflow-auto bg-slate-100 p-3 sm:p-4 md:p-6">
        <div className="mx-auto flex min-h-full w-full items-start justify-center">
          {pageSize && previewWidth > 0
            ? <div className="h-fit max-w-full shadow-[0_12px_35px_rgba(15,23,42,0.16)]">
              <PdfCanvas
                pdf={pdf}
                pageNumber={pageNumber}
                scale={renderScale}
                orientation={orientation}
                className="block bg-white"
              />
            </div>
            : <p role="status" className="py-16 text-sm font-medium text-slate-500">Fitting preview to your screen…</p>}
        </div>
      </div>

      <div className="flex gap-2 overflow-x-auto border-t border-slate-200 bg-white p-3">
        {Array.from({ length: totalPages }, (_, index) => index + 1).map((page) => (
          <button
            key={page}
            type="button"
            onClick={() => setPageNumber(page)}
            className={`shrink-0 rounded-md border p-1 ${page === pageNumber ? 'border-blue-600 bg-blue-50' : 'border-slate-200 bg-slate-50'}`}
            aria-label={`View page ${page}`}
          >
            <PdfCanvas pdf={pdf} pageNumber={page} scale={0.16} orientation={orientation} className="block" />
          </button>
        ))}
      </div>
    </div>
  )
}
