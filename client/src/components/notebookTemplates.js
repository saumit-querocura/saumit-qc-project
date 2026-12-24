// Whole-notebook templates: a notebook with a tree of pages, opened only through their own link
// (https://agram.work/t/<key>, which forwards to /app?template=<key>). They are not listed in the template gallery.
const t = (text, marks) => ({ type: 'text', text, ...(marks ? { marks } : {}) });
const p = (text) => (text ? { type: 'paragraph', content: [t(text)] } : { type: 'paragraph' });
const todo = (...items) => ({ type: 'taskList', content: items.map((i) => ({ type: 'taskItem', attrs: { checked: false }, content: [p(i)] })) });
const callout = (emoji, tone, text) => ({ type: 'callout', attrs: { emoji, tone }, content: [p(text)] });
const doc = (...content) => ({ type: 'doc', content: content.length ? content : [p('')] });

// The same two pages under every subject: practicals (with their own doubts) and doubts
const practicals = (...content) => ({ title: 'Practicals', icon: '🖊️', content: doc(...content), children: [{ title: 'Doubts', icon: '✏️', content: doc() }] });
const doubts = { title: 'Doubts', icon: '🗺️', content: doc() };

export const NOTEBOOK_TEMPLATES = {
  'class-12': {
    title: 'Class 12',
    icon: '📚',
    cover: 'ocean',
    hint: 'Physics, Chemistry, Math, Computers and English: every chapter as a checklist, with Practicals and Doubts pages for each subject.',
    pages: [
      {
        title: 'Physics', icon: '📘',
        content: doc(todo(
          '1. electric charges and fields', '2. electrostatic potential and capacitance', '3. current electricity', '4. moving charges and magnetism',
          '5. magnetism and matter', '6. electromagnetic induction', '7. alternating current', '8. electromagnetic waves',
          '9. ray optics and optical instruments', '10. wave optics', '11. dual nature of radiation and matter', '12. atoms', '13. nuclei', '14. semiconductors',
        )),
        children: [practicals(), doubts],
      },
      {
        title: 'Chemistry', icon: '📗',
        content: doc(todo(
          '1. Solutions', '2. Electrochemistry', '3. Chemical Kinetics', '4. d and f block', '5. Coordination compounds',
          '6. Haloalkanes and haloarenes', '7. Alcohols, Phenols and ethers', '8. Aldehydes, ketones and carboxylic acids', '9. Amines', '10. Biomolecules',
        )),
        children: [practicals(todo('Salt analysis', 'Volumetric analysis', 'organic analysis')), doubts],
      },
      {
        title: 'Math', icon: '📕',
        content: doc(todo(
          '1. Relations and Functions', '2. Inverse Trigonometric functions', '3. Matrices', '4. Determinants', '5. Continuity and Differentiability',
          '6. AOD', '7. integrals', '8. AOI', '9. Differential equations', '10. Vectors', '11. 3D', '12. LPP', '13. Probability',
        )),
        children: [practicals(), doubts],
      },
      {
        title: 'Computers', icon: '📙',
        content: doc(todo(
          '1. Functions', '2. Exception Handling', '3. Data Structures', '4. File Handling', '5. Computer networks', '6. Database management', '7. 11th revision',
        )),
        children: [practicals(todo('1. Stacks', '2. File Handling', '3. Databases'), callout('📌', 'blue', 'functions and exception handling present within these codes.')), doubts],
      },
      {
        title: 'English', icon: '📓',
        content: doc(todo(
          '1. The Last Lesson', '2. Lost Spring', '3. Deep Water', '4. The Rattrap', '5. Indigo', '6. My Mother at Sixty Six', '7. Keeping Quiet',
          '8. A Thing of Beauty', '9. The Third Level', '10. The Tiger King', '11. Journey to the End of the Earth', '12. The Enemy', '13. Notice Writing',
          '14. Formal/Informal Invitation and Reply', '15. Application for a Job with Bio Data or Resume', '16. Letter to Editor', '17. Report Writing',
          '18. Article writing', '19. Poets and Pancakes', '20. The Interview', '21. Going Places', '22. A Roadside Stand', '23. Aunt Jennifer’s Tigers',
          '24. On the Face of It', '25. Memories of Childhood',
        )),
        children: [doubts],
      },
    ],
  },
};

/** How many pages a template makes, counting every level. */
export const pageCount = (pages) => pages.reduce((n, pg) => n + 1 + pageCount(pg.children || []), 0);
