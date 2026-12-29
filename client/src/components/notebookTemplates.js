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
  'jee': {
    title: 'JEE Portions',
    icon: '🎯',
    cover: 'sunset',
    hint: 'The JEE Main chapter list for Physics, Chemistry and Maths, every chapter as a checklist, with Doubts and Past papers pages under each subject.',
    pages: [
      {
        title: 'Physics', icon: '📘',
        content: doc(callout('✅', 'yellow', 'Tick each chapter once you have finished theory and solved questions on it.')),
        children: [
          { title: 'Class 11', icon: '1️⃣', content: doc(todo(
            '1. Units and measurements', '2. Kinematics', '3. Laws of motion', '4. Work, energy and power', '5. Rotational motion',
            '6. Gravitation', '7. Properties of solids and liquids', '8. Thermodynamics', '9. Kinetic theory of gases', '10. Oscillations and waves',
          )) },
          { title: 'Class 12', icon: '2️⃣', content: doc(todo(
            '1. Electrostatics', '2. Current electricity', '3. Magnetic effects of current and magnetism', '4. Electromagnetic induction and alternating currents',
            '5. Electromagnetic waves', '6. Optics', '7. Dual nature of matter and radiation', '8. Atoms and nuclei', '9. Electronic devices', '10. Experimental skills',
          )) },
          doubts,
          { title: 'Past papers', icon: '📄', content: doc(callout('📌', 'blue', 'Previous year questions and mock tests you have done, with your score.')) },
        ],
      },
      {
        title: 'Chemistry', icon: '📗',
        content: doc(callout('✅', 'yellow', 'Tick each chapter once you have finished theory and solved questions on it.')),
        children: [
          { title: 'Physical', icon: '🧪', content: doc(todo(
            '1. Some basic concepts in chemistry', '2. Atomic structure', '3. Chemical bonding and molecular structure', '4. Chemical thermodynamics',
            '5. Solutions', '6. Equilibrium', '7. Redox reactions and electrochemistry', '8. Chemical kinetics',
          )) },
          { title: 'Inorganic', icon: '🧱', content: doc(todo(
            '1. Classification of elements and periodicity', '2. p-block elements', '3. d- and f-block elements', '4. Coordination compounds',
          )) },
          { title: 'Organic', icon: '⚗️', content: doc(todo(
            '1. Purification and characterisation of organic compounds', '2. Basic principles of organic chemistry', '3. Hydrocarbons', '4. Haloalkanes and haloarenes',
            '5. Alcohols, phenols and ethers', '6. Aldehydes, ketones and carboxylic acids', '7. Amines', '8. Biomolecules', '9. Principles related to practical chemistry',
          )) },
          doubts,
          { title: 'Past papers', icon: '📄', content: doc(callout('📌', 'blue', 'Previous year questions and mock tests you have done, with your score.')) },
        ],
      },
      {
        title: 'Mathematics', icon: '📕',
        content: doc(callout('✅', 'yellow', 'Tick each chapter once you have finished theory and solved questions on it.')),
        children: [
          { title: 'Class 11', icon: '1️⃣', content: doc(todo(
            '1. Sets, relations and functions', '2. Complex numbers and quadratic equations', '3. Permutations and combinations', '4. Binomial theorem',
            '5. Sequences and series', '6. Trigonometry', '7. Straight lines', '8. Conic sections', '9. Statistics and probability', '10. Mathematical reasoning',
          )) },
          { title: 'Class 12', icon: '2️⃣', content: doc(todo(
            '1. Matrices and determinants', '2. Continuity and differentiability', '3. Applications of derivatives', '4. Integrals', '5. Applications of integrals',
            '6. Differential equations', '7. Vector algebra', '8. Three dimensional geometry', '9. Probability', '10. Inverse trigonometric functions',
          )) },
          doubts,
          { title: 'Past papers', icon: '📄', content: doc(callout('📌', 'blue', 'Previous year questions and mock tests you have done, with your score.')) },
        ],
      },
    ],
  },
};

/** How many pages a template makes, counting every level. */
export const pageCount = (pages) => pages.reduce((n, pg) => n + 1 + pageCount(pg.children || []), 0);
