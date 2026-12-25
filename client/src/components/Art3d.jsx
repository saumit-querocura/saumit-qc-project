// The rendered 3D objects used on the Home shortcuts and on empty pages. Purely decorative: the words beside each
// one say the same thing, so screen readers skip them.
import task from '../assets/art/task.webp';
import chat from '../assets/art/chat.webp';
import notebook from '../assets/art/notebook.webp';
import calendar from '../assets/art/calendar.webp';
import inbox from '../assets/art/inbox.webp';
import folder from '../assets/art/folder.webp';
import sun from '../assets/art/sun.webp';
import search from '../assets/art/search.webp';

const ART = { task, chat, notebook, calendar, inbox, folder, sun, search };

export default function Art3d({ name, size = 112, className = '' }) {
  return <img className={`art-3d ${className}`} src={ART[name]} width={size} height={size} alt="" aria-hidden="true" decoding="async" draggable="false" />;
}
