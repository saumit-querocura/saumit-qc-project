import { Node } from '@tiptap/core'
export const LiveFigure = Node.create({
  name: 'lectureFlow',
  group: 'block',
  addGlobalAttributes() {
    return [
      {
        types: ['heading'],
        attributes: {
          lectureTopic: {
            default: null,
            parseHTML: (el) => el.getAttribute('data-lecture'),
            renderHTML: (attrs) => (attrs.lectureTopic ? { 'data-lecture': attrs.lectureTopic } : {}),
          },
        },
      },
    ]
  },
  content: 'paragraph paragraph',
  defining: true,
  parseHTML: () => [{ tag: 'figure.agram-flow', contentElement: 'div' }],
  renderHTML: () => ['figure', { class: 'agram-flow', 'aria-label': 'Cause and effect' }, ['div', 0]],
})
