// Shared mutable state for the viewer. All modules import this object and mutate its properties.
export const state = {
  pdfDoc:           null,
  totalPages:       0,
  scale:            1.5,
  pdfId:            null,
  highlights:       [],
  notes:            [],
  pendingSelection: null,
  eraseMode:        false,
  noteMode:         false,
  pendingNoteColor: '#FFD600',
  pendingNoteSide:  'right',
  currentPage:      1,

  // pageNum → { wrapper, naturalW, naturalH, rendered, renderTask }
  pages: new Map(),
};
