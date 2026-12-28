import { useEffect, useMemo, useState } from 'react';
import { useStore } from '../store.jsx';
import { appName, PRODUCT } from '../brand.js';
import { inviteLink } from './Teams.jsx';
import { api, BUILT_IN_SERVER, desktop, getServerUrl } from '../api.js';
import { Icon, Modal } from './ui.jsx';

export const APP_VERSION = typeof __APP_VERSION__ !== 'undefined' ? __APP_VERSION__ : '0.0.0';
const DOWNLOAD_URL = 'https://github.com/saumit-querocura/saumit-qc-project/releases/latest/download/Agram-Setup.exe';

const cmp = (a, b) => {
  const pa = String(a).split('.').map(Number), pb = String(b).split('.').map(Number);
  for (let i = 0; i < 3; i++) if ((pa[i] || 0) !== (pb[i] || 0)) return (pa[i] || 0) - (pb[i] || 0);
  return 0;
};

/** Highlights shown once after someone updates to a version. Newest first. */
const CHANGES = {
  '2.37.0': [
    ['lock', 'Your account is harder to break into. Guessing a password or a sign-in code is stopped sooner, wherever the tries come from, and Agram emails you when your password or two-step sign-in changes.'],
    ['logout', 'Sign out another device and it stops getting anything at once, even if Agram is still open there.'],
  ],
  '2.36.0': [
    ['link', 'Every screen now has its own address. Back and Forward work, reloading keeps you where you were, and on Android the Back button goes back a step instead of closing Agram.'],
    ['copy', 'Copy a link to a task, a project, a notebook page or any screen, and send it. It opens right there for people who can already see it.'],
  ],
  '2.35.0': [
    ['calendar', 'The calendar is redrawn: every meeting has its own colour, Week shows the hours of the day, and a line marks the time now. On computers, drag a meeting to another time, or click an empty spot to plan something there.'],
    ['sun', 'Day has a small month beside it on computers, and Month on phones is a clear grid of dates with the day’s plan underneath.'],
    ['check', 'Integrations calls an AI assistant connected only while it is really in touch. Disconnect it in Claude, and Agram stops showing it as connected.'],
  ],
  '2.34.0': [
    ['calendar', 'Dates are read the way you say them: “day after tomorrow 3pm” is two days away, 5/1 is 5 January (May 1 for teams in the United States), and Hindi works too: “कल शाम 5 बजे” or “kal shaam 5 baje”.'],
    ['check', 'Finished a task by mistake? The message that pops up now has Undo. For a repeating task, it takes back the next copy too.'],
    ['flag', 'New tasks no longer say they are behind. The note appears only once a good part of the time has gone, and says why in plain words.'],
    ['search', 'Search forgives typos: look for “baner” and Agram asks if you meant “banner”.'],
    ['sun', 'Up next puts what is due soonest first, morning briefs skip empty days, and your inbox keeps only today’s brief.'],
  ],
  '2.33.1': [
    ['check', 'Continue with Google now works in the Android and Windows apps too. Google opens in your browser, which shows a code to type into Agram.'],
  ],
  '2.33.0': [
    ['sparkle', 'Agram has a new look: warm paper pages, a lighter menu, clearer headings and the sunrise colours from our website, on Windows, Android and in the browser. Dark mode is redrawn to match, and teams with their own brand colours keep them.'],
    ['sun', 'Home opens on a real 3D landscape that changes with the time of day: sunrise, daylight, sunset or moonlight. The shortcuts and empty pages have matching 3D pictures.'],
    ['team', 'The Follings are now the same 3D characters as on our website: Veylo, Mimri, Pelliko, Brackit and Zivelle still blink, wave, nap and follow your pointer, now with real light and shape.'],
    ['image', 'Messages, Plans and Workflows match the new look too: cream paper, peach bubbles for your own messages and warmer pages.'],
    ['chat', 'On phones, the menu bar now floats above the page with New task in the middle, and filters sit in one row you can swipe.'],
  ],
  '2.32.0': [
    ['chat', 'Post Agram updates in Slack, Microsoft Teams, Discord, Google Chat, Mattermost or Rocket.Chat: new tasks, finished work, comments and events, as short readable messages.'],
    ['download', 'Move to Agram from Trello, Asana, Jira, ClickUp, Todoist, Notion, monday.com or Linear. Agram reads each app’s export with its statuses, priorities, dates and labels.'],
    ['calendar', 'See your Google, Outlook or Apple calendar inside Agram’s calendar, so clashes with outside meetings show up. Only you see them.'],
    ['trash', 'Delete a notebook you own from its Share settings. Agram asks first and lists what goes with it.'],
    ['book', 'Agram Live lecture notes have been retired. Notes it already wrote stay in your notebooks.'],
    ['check', 'Smoother everyday use: “send April invoices today” now sets today as the due date, task schedules read “On track” or “Behind” instead of a percentage, and the mascot no longer covers the search box.'],
  ],
  '2.29.0': [
    ['book', 'Notebook databases: keep projects, bugs, reading lists, meetings or contacts as pages with properties, and see them as a table, board, list, gallery or calendar. Each view keeps its own filters, sorting and grouping'],
    ['edit', 'Write like a wiki: type [[ to link another page and see which pages link back, fold text away in toggles, put blocks in columns, add a table of contents, and drag any block to move it'],
    ['search', 'Search everything with filters: messages and thread replies, tasks, notebook pages, files and people, narrowed by who, where, when and status. Type from:ravi or is:open as shortcuts'],
    ['bolt', 'Workflows: let Agram do routine steps for you. Pick what starts it (a task is done, someone posts, a form is filled in, every weekday at 9:30) and what happens next. It reads back in plain words and shows an example run before you turn it on'],
    ['sparkle', 'Connect your AI assistant: Claude, ChatGPT, Cursor and others can now find your work, plan your day, update tasks, catch up on chats and write notebook pages for you. Set it up in Settings → Integrations & AI'],
    ['calendar', 'See your Agram deadlines and events in Google Calendar, Outlook or Apple Calendar with a private calendar link'],
    ['chat', 'Get alerts, GitHub activity and messages from other apps in your chats, and send Agram events to Zapier, Make or n8n'],
    ['bolt', 'Type / in any chat to make tasks, reminders, polls and events, see what will happen before you send, and tick things off right on the card. Admins can add commands from their own tools. Commands work in thread replies too'],
    ['team', 'Shared chats: talk with another organisation, clients or guests in one chat, with each side clearly marked and your own rules for who can join. They show in your Messages list too, and you can see when someone from the other side is typing'],
    ['book', 'Notebooks on phones: the page list now fills the screen and scrolls all the way to your last page'],
  ],
  '2.28.0': [
    ['sparkle', 'Agram now speaks 22 languages: Assamese, Bengali, Gujarati, Hindi, Kannada, Marathi, Malayalam, Manipuri, Odia, Sikkimese, Tamil and Telugu, plus Spanish, French, German, Greek, Italian, Portuguese, Indonesian, Filipino and Vietnamese. Pick yours in Settings. Manipuri and Sikkimese cover the main screens for now'],
    ['checklist', 'Voice typing listens in more of those languages, and dates follow the language you choose'],
    ['sparkle', 'A shorter sign-up, with Google first when it is available'],
    ['sparkle', 'A clearer Privacy Policy and Terms of Service'],
  ],
  '2.27.0': [
    ['sun', 'Home now shows the sky of the moment behind layered hills: a rosy dawn, a bright day, an amber sunset or a starry night, and the whole page follows it'],
    ['checklist', 'Home now lists more of your tasks, with quick buttons for a new task, messages, notebooks and events'],
  ],
  '2.26.1': [
    ['sparkle', 'Agram for Android has a new icon: the Agram mark lit by a sunrise of red, orange, yellow and green'],
  ],
  '2.26.0': [
    ['sparkle', 'A new sign-in screen, with a show-password button'],
    ['sparkle', 'Moving light in the sidebar, and a warm red, orange and yellow glow on every task'],
  ],
  '2.25.0': [
    ['sparkle', 'Agram has a new home: agram.work. The old address keeps working, so nothing changes for you'],
  ],
  '2.24.1': [
    ['activity', 'Analytics can be opened by more than one person, and lists everyone who has signed up, with when they last signed in'],
  ],
  '2.24.0': [
    ['sparkle', 'Message effects: send with confetti, fireworks, hearts, balloons, sparkles or a rangoli, and words like “congratulations” or “happy Diwali” bring their own'],
    ['chat', 'Messages look richer, and the team board’s columns now fit their cards'],
    ['settings', 'Settings has a menu on the left with a tab for each topic, including Sounds & alarms with seven ringtones'],
    ['activity', 'Insights now say what stands out: on-time delivery, how long tasks take, who is overloaded, what is stuck and how each project is doing'],
    ['user', 'New here? A few quick questions set your name, look, alarm sound and language (skip any time)'],
    ['download', 'Android app: files save to Downloads, the status bar matches light or dark mode, and a calm screen shows when you’re offline'],
  ],
  '2.23.0': [
    ['check', 'Tidier everywhere: board columns line up, every page header is the same height, and row buttons appear when you point at a row'],
    ['sparkle', 'The voice assistant is paused for now while we make it better. Voice typing in chats and Add anything still works'],
  ],
  '2.22.0': [
    ['sparkle', 'A calmer, sharper look: tighter corners, softer gradients in your team’s colours, and smoother motion when pages, dialogs and tasks open'],
  ],
  '2.21.2': [
    ['chat', 'Messages page and tips tidied up'],
  ],
  '2.21.1': [
    ['phone', 'Call relay through Cloudflare: calls connect from strict office and mobile networks, and daily call time follows Cloudflare’s free monthly traffic'],
  ],
  '2.21.0': [
    ['phone', 'Calls connect from strict office and mobile networks through Agram’s own call relay'],
    ['clock', 'Daily call time: everyone gets a fair share of voice and video minutes each day, shown in Settings → Calls. A call shows the minutes left near the end, and times reset at midnight'],
  ],
  '2.20.4': [
    ['bell', 'Android app: messages, calls, task reminders and new tasks now arrive as notifications from Agram itself, showing who wrote and what, and no longer twice through Chrome'],
    ['check', 'No pop-ups on top of Agram while you are using it, except incoming calls'],
  ],
  '2.20.3': [
    ['check', 'Every Agram app now connects to the Agram cloud server. Computers no longer host a team themselves, so there is nothing to keep switched on'],
  ],
  '2.20.2': [
    ['chat', 'English only: it no longer mistakes English for Hindi. Indian accents and names are still heard right, and “schedule” is understood however it’s said'],
    ['check', 'Understands far more of what’s said: names the speech model splits (“you dantika” is Udantika), times in words (“at half past four”), and small slips like “a meet with” or “add a test”'],
    ['lock', 'Keeps listening by itself: if the microphone is unplugged or switched, the voice engine stops, or the computer wakes from sleep, Agram recovers on its own without losing what you just said'],
  ],
  '2.20.1': [
    ['check', '“Schedule” is heard however you say it: “shed-yool”, “sked-jool”, even when the speech model writes “should you”'],
  ],
  '2.20.0': [
    ['lock', 'Your voice is understood on your own device. Nothing you say is recorded or sent anywhere'],
    ['chat', 'Say it however you say it: “uh-grum”, “ah-gram”, “ugrum”. Agram hears you even while you’re in another app or it’s in the tray, does the task, and confirms with a notification'],
    ['check', 'It also answers “What’s due today?”, “Any meetings tomorrow?” and “What did I miss?”, marks tasks done, opens pages, and asks when something is unclear'],
    ['bolt', 'It remembers what it just did: “move it to 5”, “invite Arjun too”, “make it urgent”, “undo”. Two requests in one sentence work, and so does changing existing work: “Move my call with Kavya to 4”, “Give the invoice task to Arjun”, “Cancel the design review”'],
    ['search', 'It knows your team’s names, so unusual names are heard and spelled right'],
  ],
  '2.19.1': [
    ['chat', 'When someone asks you to do something by a date in chat, an “Add as task” button appears under their message, with the date already read'],
    ['search', 'Search understands what you mean: “overdue”, “Rohan’s tasks”, “urgent this week”, “unassigned”, “due tomorrow”'],
    ['copy', 'Adding a task that’s already open? Agram points you to the existing one first'],
    ['star', 'Every page opens like Home: an open title, no heavy boxes. Inbox, Files, Notebooks, Events and My Day match'],
    ['bolt', 'Agram touches where they help: a gradient New task button, a brand marker on the page you’re on, and the Agram film behind sign-in'],
    ['check', 'Progress bars match everywhere: Agram blue while underway, teal when done. Calmer notices without glow'],
  ],
  '2.19.0': [
    ['chat', 'Make a task or event from any message and it’s already filled in: a clean title, who it’s for, the date and time, and how urgent it is. Press Enter to create it'],
    ['plus', 'Home has one line for everything: type “Ask Rohan to send the invoice by Friday” or “Call with Kavya tomorrow 4pm” and it becomes a task or event as you type'],
    ['clock', 'Plain words work everywhere you add work: “urgent”, “every Monday”, “by EOD”, “before the 7th”, “Rohan: fix the menu”'],
    ['calendar', 'A Today panel on Home shows your events and deadlines in time order'],
    ['star', 'A living Agram film behind your Home greeting: silk in Agram colours, the Agram mark with comets circling its orbit, in light and dark. Pause motion stops it, and it stays still when your device asks for less motion'],
  ],
  '2.18.0': [
    ['star', 'Tap a Folling three times quickly to tickle it. They also cheer when you finish a task, and notice mornings, late nights, days off and festivals'],
    ['check', 'Quick add keeps “for November” and “from Monday” in your title instead of guessing a date, and a date you pick yourself never changes the title'],
    ['settings', 'Calmer screens: low schedule risk is quiet text, section headings without coloured bars, and screens that load faster'],
    ['star', 'A brighter, quieter look: work sits on clean white sheets, schedule risk only stands out when it’s serious, and dark mode uses calm greys instead of cyan'],
    ['plus', 'A lighter New task window: typing shortcuts fold away, files are one button, and dialogs float on a soft shadow'],
    ['phone', 'On phones, task lists read as tidy rows and long chat messages keep their menu in reach. On wide screens, the Follings sit in the title bar instead of over your work'],
  ],
  '2.17.29': [
    ['home', 'A clearer workspace, with redesigned notebooks and a daily agenda'],
    ['search', 'Filter chat by sender, date, or files and preview attachments in Agram'],
    ['flag', 'Track a decision privately or turn a message into an assigned task or an event'],
  ],
  '2.17.28': [
    ['search', 'Find older messages and shared files without losing your place'],
    ['chat', 'Reply in threads and catch up on conversations you joined'],
    ['activity', 'Filter your Inbox and open the exact task or conversation'],
  ],
  '2.17.27': [
    ['star', 'The Follings have softer landings, curious glances and individual greetings'],
    ['home', 'Clearer navigation, Messages, Events and Settings on desktop and phone'],
  ],
  '2.17.26': [
    ['star', 'The five Follings wander through Home with natural steps, gestures and moving speech bubbles'],
    ['chat', 'Tap a Folling to swap stories, spark an idea or get another Folling’s take'],
  ],
  '2.17.25': [
    ['star', 'Find Follings in more rooms on desktop and phone, and see a different little landing for each character'],
  ],
  '2.17.24': [
    ['star', 'Meet the Follings: larger, unboxed companions you can move around the workspace'],
    ['home', 'A new Android welcome and a clearer, touch-friendly workspace'],
    ['board', 'Navigate the team board more easily and reorder My Day by touch'],
    ['activity', 'Open the last complete day in your private Analytics trends'],
  ],
  '2.17.23': [
    ['team', 'Save and approve Enterprise blueprints, then apply only your reviewed starter labels'],
  ],
  '2.17.22': [
    ['team', 'Enterprise admins can turn onboarding answers into a reviewable organisation blueprint'],
  ],
  '2.17.21': [
    ['tag', 'Pricing now separates available features from planned capabilities'],
  ],
  '2.17.20': [
    ['home', 'Explore a day in Agram through three interactive chapters on the public website'],
  ],
  '2.17.19': [
    ['tag', 'Choose your plan directly in Settings → Plans & access'],
    ['home', 'See how Agram works and compare all seven plans from the redesigned homepage'],
    ['activity', 'See the schedule-risk score on your tasks without opening Insights'],
    ['calendar', 'A clearer way to schedule and review events'],
  ],
  '2.17.18': [
    ['tag', 'Choose and change your Agram plan free during early access'],
    ['lock', 'Student early access requires no proof; your sign-in protection stays on'],
    ['activity', 'Personal Insights explains which deadlines need attention and where a plan is missing details'],
  ],
  '2.17.17': [
    ['chat', 'Clearer message text, links, timestamps, and composer hints on every chat wallpaper'],
    ['tag', 'A cleaner pricing page and in-app comparison, with the same prices and plans'],
  ],
  '2.17.16': [
    ['image', 'Agram Orbit is the new chat default and follows light or dark mode'],
    ['check', 'Choose a different wallpaper or Plain for any conversation'],
  ],
  '2.17.15': [
    ['image', 'Give each chat its own wallpaper without changing what anyone else sees'],
    ['activity', 'Private Personal Insights shows your completions, logged time, and upcoming deadlines on eligible plans'],
  ],
  '2.17.14': [
    ['settings', 'Find Settings directly in the sidebar, with clearer sections for your account and workspace'],
    ['clock', 'Set a custom repeat every 2–52 weeks on eligible plans'],
    ['lock', 'Business and Enterprise admins can filter audit reports and download matching records'],
  ],
  '2.17.13': [
    ['home', 'Create a private Personal space without joining a team'],
    ['activity', 'Teams Pro and above get weekly capacity, custom task fields, and status-triggered rules'],
    ['team', 'Business and Enterprise workspace admins can issue verified bulk employee invitations'],
  ],
  '2.17.12': [
    ['star', 'Compare all seven Agram plans in the app and on the website'],
    ['check', 'Available early-access features are temporarily free, with no automatic billing'],
    ['team', 'Workspace plan rules keep Journey XP out of Teams Pro, Business and Enterprise'],
  ],
  '2.17.11': [
    ['home', 'A clearer Android Home, bottom navigation, and chat filters'],
    ['inbox', 'Task assignments can reach your phone even when Agram is open on Windows'],
    ['paperclip', 'Add documents directly while creating a task'],
  ],
  '2.17.10': [['chat', 'Android chats and controls fit narrow screens and stay above the keyboard'], ['inbox', 'Android devices can receive alerts even if your desktop is open']],
  '2.17.8': [['download', 'You can download the signed Android app directly from the Agram website']],
  '2.17.7': [
    ['home', 'On phones, switch workspaces from the header and create tasks or events from the bottom bar'],
    ['chat', 'Phone chats use the full screen, with bigger reply controls and a composer that stays above the keyboard'],
  ],
  '2.17.6': [
    ['home', 'The Home greeting uses your team’s logo, or the Agram mark when none is set'],
    ['team', 'Long team names and task labels wrap so they are readable on smaller screens and with larger text'],
  ],
  '2.17.5': [
    ['home', 'Home has a new At a glance section for deadlines, unread messages, and the team board'],
    ['star', 'Cleaner navigation puts Messages and Events up front and makes your settings easier to reach'],
  ],
  '2.17.4': [
    ['chat', 'Windows chat notifications can open the right conversation or send an inline reply from the notification itself'],
  ],
  '2.17.3': [
    ['chat', 'See messages from other teams and reply from the alert without leaving the team you’re working in'],
  ],
  '2.17.2': [
    ['sun', 'Light mode is softer and is the default until you choose a different mode'],
    ['check', 'Your Light, Dark, or System choice follows your account on the web and Windows'],
  ],
  '2.17.1': [
    ['star', 'A new Home greeting brings your daily progress and quick actions together, with motion you can pause'],
    ['chat', 'Messages can send even if a notification fails, and retry keeps one copy'],
    ['check', 'Focus Radio plays bundled tracks on Windows and the web, with volume and track controls'],
  ],
  '2.17.0': [
    ['star', 'Agram feels brighter and easier to scan across Home, boards, messages, calendar, and achievements'],
    ['calendar', 'Switch the calendar between day, week, work week, and month; mark personal leave and respond to event invitations'],
    ['chat', 'Reply directly to a message so conversations keep their context'],
    ['clock', 'Describe an event naturally: Agram picks out its title and times, and gives a single start time a one-hour slot'],
  ],
  '2.15.0': [
    ['clock', 'Task reminders open a full-screen Agram clock on Windows and a full-window alarm on the web, with repeating sound, five-minute snooze, dismiss and a link to the task'],
    ['check', 'Try the new alarm in Settings → Notifications. Browser push notifications remain the fallback when Agram is closed'],
  ],
  '2.14.0': [
    ['star', 'Agram’s new public website: an interactive sample project, larger workspace previews, a step-by-step product tour, and a more expressive design'],
    ['check', 'The desktop host now reports its server version correctly, making website updates easier to verify'],
  ],
  '2.13.0': [
    ['star', 'Agram has a refreshed website and workspace, with the original logo colours, cleaner navigation and more readable task views'],
    ['check', 'Home brings new assignments and upcoming work into focus; settings, notebooks and file search are easier to navigate'],
    ['calendar', 'Open tasks in Calendar and Timeline using the keyboard; the calendar scrolls within its own area on smaller screens'],
    ['chat', 'Message and notebook controls are easier to reach using touch or keyboard, with quieter styling across light and dark themes'],
  ],
  '2.12.1': [
    ['check', 'Signing in after reinstalling: if the app was pointed at the wrong server, it now finds your account at your team’s main address by itself instead of saying “wrong password”'],
    ['settings', 'If this computer is hosting its own team server, the sign-in screen says so and offers “Stop hosting on this computer”'],
  ],
  '2.12.0': [
    ['bell', 'Reminders before a deadline: on any task with a due date, pick 4 hours, 1 hour, 30 minutes and/or 5 minutes before. Everyone assigned gets them, on their phone and computer too'],
    ['clock', 'Move the deadline or add a time and the reminders move with it. A date without a time counts as due at 6:00 pm'],
  ],
  '2.11.1': [
    ['lock', 'People who open Agram’s website no longer see your team’s name: the sign-in page is the same for everyone, and only invite links show a team'],
    ['star', 'The website now appears on any public address of your server, so it works straight away on your own domain'],
  ],
  '2.11.0': [
    ['star', 'Agram has a website: your public address now greets visitors with a tour of Agram, and the app itself is at /app (sign-in, invite and reset links work as before)'],
    ['check', '“Test the relay” in Settings → Calls now says why a relay refused, for example a disabled key, instead of just “blocked”'],
    ['check', 'On phones, task lists fit the screen: Group and Sort no longer run off the edge, and you can swipe the table to see every column'],
  ],
  '2.10.0': [
    ['phone', 'Calls connect from more places: the call relay can use Cloudflare, your own relay server and Metered together, and switches if one stops answering'],
    ['lock', 'Admins can send every call through the relay, so nobody in a call sees anyone else\'s internet address (Settings → Calls)'],
    ['check', 'New “Test the relay” button in Settings → Calls shows whether calls can get through from the network you are on'],
  ],
  '2.9.0': [
    ['star', 'X-factor is now Agram: bring everything into focus. New logo, new colours, same app'],
    ['check', 'Your teams, tasks, chats, notebooks and settings are all still here, and updates keep arriving as before'],
    ['settings', 'On Windows the app is now called Agram everywhere (Start menu, taskbar, Task Manager) with the new icon; start-with-Windows moves over by itself'],
  ],
  '2.8.0': [
    ['star', 'Easier for everyone: bigger text, high contrast, a very readable font, bigger buttons, less motion, and Simple mode (Settings → Easier to use)'],
    ['mic', 'Speak instead of typing: the 🎤 button in New task, chat and comments understands Hindi and English'],
    ['check', 'Works better with screen readers and the keyboard, with clearer text contrast everywhere'],
    ['bolt', 'Works offline: Agram opens without internet, and tasks, checklist ticks, comments and messages you add are sent when you are back'],
    ['inbox', 'New accounts confirm their email with a code, which keeps fake accounts out'],
    ['lock', 'Security: two-step sign-in with a code by email (no app needed), your signed-in devices, an email when someone signs in from a new device, and an audit log for admins'],
    ['lock', 'Encryption: lock a notebook page with a passphrase (only people who know it can read it); files are encrypted on the server'],
    ['flag', 'India: हिन्दी, Monday-to-Saturday weeks, holidays on the calendar, GST/TDS/tax dates that repeat, WhatsApp invites, data saver for calls'],
    ['book', 'New: Notebooks. Notes just for you, shared with chosen people, or for the whole team, with beautiful covers, icons and 8 templates'],
    ['edit', 'Rich pages: type / for headings, checklists, callouts, tables, images and more; @ to mention someone; colours, highlights and links'],
    ['clock', 'Pages save by themselves, update live for everyone, and keep a history you can restore'],
    ['download', 'Settings → Your data: download a copy of everything Agram keeps about you'],
    ['comment', 'Reply to comments on a task, and react to them with emoji'],
    ['checklist', 'Turn the points in a description into a checklist: edit them first, then add them in one click'],
    ['activity', 'Catch-up summary shows what the task is about and offers a tidier description you can fine-tune'],
    ['phone', 'Calls: add people mid-call, choose your microphone, camera and speakers, see who is talking, and go full window'],
    ['star', 'Branding: your tagline now shows in the sidebar, on Home and on invites; dark-mode logo used everywhere; option to hide the Agram name'],
  ],
  '2.7.0': [
    ['phone', 'Calls: fixed sound not playing, so you now hear the other person straight away'],
    ['video', 'Sharper video from the first second (HD), and clear text when sharing your screen'],
    ['bolt', 'Calls connect faster and recover by themselves from short network drops'],
    ['flag', 'A signal-strength indicator for each person on a call'],
    ['inbox', 'Admins: Settings → Email and Settings → Calls show what is switched on, with a test email button'],
  ],
  '2.6.0': [
    ['chat', 'Português: choose the language in Settings or on the sign-in screen (starter projects too)'],
    ['trash', 'Delete my account: in Settings, with a clear preview of what happens in each team'],
    ['lock', 'Terms of service, and an updated privacy policy'],
    ['check', 'Fixed: the daily-goal ring on Home fills up again'],
  ],
  '2.5.0': [
    ['bolt', 'Faster for everyone, even with thousands of teams on one server'],
    ['check', 'Satisfying details: ticks draw themselves, numbers count up, and your daily goal glows when you hit it'],
    ['star', 'A small celebration the moment you reach your daily goal'],
    ['bell', 'Calmer notifications: at most three at a time, each showing how long it stays'],
  ],
  '2.4.0': [
    ['star', 'A guided tour of the whole app, highlighting the real buttons as it goes (replay it from Help)'],
    ['lock', 'Forgot your password? Get a reset link by email; plus “Sign out of all other devices”'],
    ['chat', 'Phones: Messages in the bottom bar, and every page under “More”'],
    ['check', 'Fits every screen: no more panels running off the edge on phones'],
  ],
  '2.3.0': [
    ['star', 'Starter packs: begin a team with a ready-made project (Marketing, Events, Software, Office, Clinic…)'],
    ['check', 'Getting started: a short checklist for everyone, and a tip the first time you open each page'],
    ['help', 'Help: searchable answers to common questions, from the ? button at the top'],
    ['bolt', 'Smoother and faster: gentle transitions, quicker loading, and built for many teams at once'],
  ],
  '2.2.0': [
    ['bell', 'Messages, tasks and calls notify you even when Agram is closed (browser and phone) or hidden in the tray'],
    ['phone', 'A call from another of your teams offers to switch so you can answer'],
    ['flag', 'New tasks: pick the urgency from a menu'],
    ['calendar', 'Choose “Due by” a date and time, or “From → to” for work that runs over a period'],
  ],
  '2.1.0': [
    ['search', 'Search everything with Ctrl K: tasks, messages, documents, people and projects'],
    ['paperclip', 'Files: every document shared on tasks and in chats, in one place'],
    ['chat', 'Chat: reactions, “Seen”, typing…, @mentions that notify, and “Make this a task”'],
    ['bolt', 'At risk: tasks due soon but less than half done are flagged before they slip'],
    ['settings', 'Fixed: “Start Agram when I sign in to Windows” now stays ticked'],
  ],
  '2.0.0': [
    ['chat', 'Messages: chat one to one, in groups or with everyone, and share files'],
    ['phone', 'Voice and video calls with screen sharing, from any chat or the People page'],
    ['paperclip', 'Attach documents to tasks; transfer a task to someone else in two clicks'],
    ['calendar', 'Moving a deadline asks why, and whoever delegated the task is told'],
    ['flag', 'Progress on every task, and your daily goal now counts tasks you moved forward'],
    ['team', 'Be in as many teams as you like with one account, and switch from the top of the sidebar'],
    ['plus', 'Anyone can create a team for their company or group, and invite people with a link'],
    ['star', 'Branding: admins upload a logo and pick colours, font and name, and the whole app becomes theirs'],
    ['clock', 'Each team has its own time zone for “today”, due dates and the morning brief'],
  ],
  '1.7.0': [
    ['trash', 'Delete permanently: tasks, projects (with or without their tasks), comments, time entries, templates and Inbox notifications'],
    ['user', 'Admins can delete a person’s account completely, with or without their comments'],
    ['lock', 'Deleted items are erased from the database file, and admins can clear them from old backups too'],
  ],
  '1.6.7': [
    ['download', 'In the browser, Edge and Chrome now offer “Install Agram” as an app'],
  ],
  '1.6.6': [
    ['link', 'Connects to the team from anywhere, automatically'],
  ],
  '1.6.5': [
    ['link', 'Connecting is smarter: Agram also tries the team’s internet address'],
    ['check', '“Join an existing team instead” if you chose to host a team by mistake'],
  ],
  '1.6.4': [
    ['link', 'Connect from anywhere: Agram now reaches the team over the internet'],
    ['lock', 'Extra security for the team server'],
  ],
  '1.6.3': [
    ['star', 'Achievements: earn badges for streaks and milestones (see Settings)'],
    ['sun', 'Your week on Home, with a daily tip'],
    ['flag', 'Pick your accent colour in Settings → Appearance'],
    ['check', 'Pop-up windows can no longer be hidden behind other panels'],
  ],
  '1.6.2': [
    ['check', 'Fixed a crash when Agram was opened while already running'],
  ],
  '1.6.1': [
    ['download', 'Turning on automatic updates is more reliable, with an administrator option'],
  ],
  '1.6.0': [
    ['star', 'Launch checklist and an invite message for admins'],
    ['download', 'Import tasks from a spreadsheet (CSV)'],
    ['archive', 'Backups can also be copied to OneDrive or a USB drive'],
    ['check', 'Many small fixes, plus a check that your app matches the team server'],
  ],
  '1.5.0': [
    ['sun', 'My Day: plan today, with suggestions and carry-over'],
    ['bell', 'Reminders on any task'],
    ['copy', 'Templates for repeat work'],
    ['timeline', 'Timeline view, saved views and project overviews'],
  ],
  '1.4.0': [
    ['bolt', 'Focus mode for distraction-free work'],
    ['user', 'Profile photos and a cleaner task panel'],
  ],
};

/** Desktop: warn when this app and the team server are on different versions. */
export function VersionBanner() {
  const [server, setServer] = useState(null);
  const [hidden, setHidden] = useState(false);
  useEffect(() => { api('/health', { retries: 0 }).then((h) => setServer(h.version)).catch(() => {}); }, []);
  if (!desktop || !server || hidden || cmp(APP_VERSION, server) === 0) return null;
  const older = cmp(APP_VERSION, server) < 0;
  return (
    <div className="update-banner" role="status">
      <Icon name="flag" size={16} />
      <span>{older
        ? <><b>Your Agram ({APP_VERSION}) is older than the team server ({server}).</b> Open Settings → App version and update, so everything works as expected.</>
        : <><b>The team server is on an older version ({server}) than your app ({APP_VERSION}).</b> Ask the person hosting Agram to restart it so it updates.</>}</span>
      <button className="btn sm ghost" onClick={() => setHidden(true)}>Dismiss</button>
    </div>
  );
}

/** Shown once after an update: what's new in this version. */
export function WhatsNew() {
  const { me, callsOn } = useStore();
  const key = `qc.seenVersion.${me.id}`;
  const [prev, setPrev] = useState(() => {
    try {
      const v = localStorage.getItem(key);
      // People who used Agram before this feature existed have seen the tour but have no version stored.
      if (!v && localStorage.getItem(`qc.welcomed.${me.id}`)) return '1.5.0';
      return v;
    } catch { return APP_VERSION; }
  });
  const mark = () => { try { localStorage.setItem(key, APP_VERSION); } catch { /* ignore */ } setPrev(APP_VERSION); };
  useEffect(() => { if (prev === null) mark(); }, []); // first install: the welcome tour covers it
  if (!prev || cmp(prev, APP_VERSION) >= 0) return null;
  const items = Object.entries(CHANGES).filter(([v]) => cmp(v, prev) > 0 && cmp(v, APP_VERSION) <= 0).flatMap(([, list]) => list)
    // While calls are switched off on the server, leave out notes about calls
    .filter(([, text]) => callsOn !== false || !/\bcall/i.test(text)).slice(0, 8);
  if (!items.length) { mark(); return null; }
  return (
    <Modal title={`What's new in Agram ${APP_VERSION}`} onClose={mark} footer={<button className="btn primary" onClick={mark}>Got it</button>}>
      <ul className="whats-new">{items.map(([icon, text]) => <li key={text}><span><Icon name={icon} size={16} /></span>{text}</li>)}</ul>
    </Modal>
  );
}

/** The address colleagues use to reach the team from anywhere (built into the app, or this page's own). */
export function publicAddress() {
  if (BUILT_IN_SERVER && !/localhost|127\.0\.0\.1/.test(BUILT_IN_SERVER)) return BUILT_IN_SERVER;
  const here = getServerUrl();
  return /localhost|127\.0\.0\.1/.test(here) ? null : here;
}

export function inviteText(team) {
  const name = appName(team.brand);
  const link = team.invite_code ? inviteLink(team.invite_code) : null;
  const store = import.meta.env.VITE_XFACTOR_STORE_URL;
  return [
    `You're invited to join ${team.name || 'our team'} on ${name}.`,
    '',
    ...(link ? [`1. Open this link to join: ${link}`, '   It works in any browser, on any computer or phone.'] : []),
    `2. On Windows you can also get the app${store ? ` from the Microsoft Store: ${store}` : `: ${DOWNLOAD_URL}`}`,
    `   then choose "Join a team" and paste the link, or the code ${team.invite_code || '(ask your admin)'}.`,
    '',
    `Already use ${PRODUCT} with another team? Sign in with the same account and this team is added next to it.`,
  ].join('\n');
}

export function InviteModal({ onClose }) {
  const { team, toast } = useStore();
  const text = inviteText(team);
  const copy = () => navigator.clipboard?.writeText(text).then(() => { try { localStorage.setItem('qc.invited', '1'); } catch { /* ignore */ } toast('Invite message copied: paste it into email, WhatsApp or Teams', 'success'); onClose(); });
  return (
    <Modal title="Invite your team" onClose={onClose} wide footer={<><button className="btn" onClick={onClose}>Close</button><a className="btn wa" href={`https://wa.me/?text=${encodeURIComponent(text)}`} target="_blank" rel="noreferrer"><span aria-hidden="true">🟢</span> Share on WhatsApp</a><button className="btn primary" onClick={copy}><Icon name="copy" size={14} /> Copy invite message</button></>}>
      <p className="muted" style={{ margin: 0 }}>Send this to colleagues by email, WhatsApp or Teams. It contains the download link and your team's invite code.</p>
      <pre className="invite-text">{text}</pre>
    </Modal>
  );
}

/** Admin-only checklist on Home until the team is set up. */
export function LaunchChecklist() {
  const { isAdmin, team, projectList, userList, templateList, setRoute, toast } = useStore();
  const [dismissed, setDismissed] = useState(() => { try { return localStorage.getItem(`qc.launchDone.${team.id}`) === '1'; } catch { return false; } });
  const [inviting, setInviting] = useState(false);
  const [backupCopy, setBackupCopy] = useState(null);
  useEffect(() => { if (isAdmin) api('/admin/status').then((s) => setBackupCopy(s.cloud ? 'cloud' : !!s.backup_copy?.dir)).catch(() => {}); }, [isAdmin]);
  const invited = (() => { try { return localStorage.getItem('qc.invited') === '1'; } catch { return false; } })();
  const steps = useMemo(() => [
    { done: !!(team.brand?.logo || team.brand?.primary || team.brand?.app_name), label: 'Make it yours: add your logo and colours', hint: 'Settings → Branding. The whole app takes on your look', action: () => setRoute({ view: 'settings', tab: 'branding' }), cta: 'Branding' },
    { done: projectList.length > 0, label: 'Create your first project', hint: 'Group related work, e.g. Website launch', action: () => setRoute({ view: 'all' }), cta: 'Use + next to Projects' },
    { done: invited || userList.length > 1, label: 'Invite the team', hint: 'Copy an invite link to send by email, WhatsApp or Teams', action: () => setInviting(true), cta: 'Invite' },
    { done: templateList.length > 0, label: 'Save a template for repeat work', hint: 'Open any task → ⋯ → Save as template', action: () => setRoute({ view: 'all' }), cta: 'Open board' },
    ...(backupCopy === 'cloud' ? [] : [{ done: backupCopy === true, label: 'Keep a second copy of backups', hint: 'Copy daily backups to OneDrive or a USB drive', action: () => setRoute({ view: 'settings', tab: 'data' }), cta: 'Set up' }]),
  ], [team.name, team.brand, projectList.length, invited, userList.length, templateList.length, backupCopy, setRoute]);
  if (!isAdmin || dismissed) return null;
  const left = steps.filter((s) => !s.done).length;
  const finish = () => { try { localStorage.setItem(`qc.launchDone.${team.id}`, '1'); } catch { /* ignore */ } setDismissed(true); toast('Nice: your team is ready to go 🚀', 'success'); };
  return (
    <section className="soft-panel launch">
      <header className="soft-h">
        <h2>Get your team set up</h2>
        <span className="muted">{`${steps.length - left} of ${steps.length} done`}</span>
        <button className="btn ghost sm" style={{ marginLeft: 'auto' }} onClick={finish}>{left ? 'Hide' : 'Done'}</button>
      </header>
      <div className="progress" style={{ marginBottom: 12 }}><i style={{ width: `${((steps.length - left) / steps.length) * 100}%` }} /></div>
      <ol className="launch-steps">
        {steps.map((s) => (
          <li key={s.label} className={s.done ? 'done' : ''}>
            <span className="ls-check">{s.done ? <Icon name="check" size={13} stroke={3} /> : null}</span>
            <div><b>{s.label}</b><span className="muted small">{s.hint}</span></div>
            {!s.done && <button className="btn sm" onClick={s.action}>{s.cta}</button>}
          </li>
        ))}
      </ol>
      {inviting && <InviteModal onClose={() => setInviting(false)} />}
    </section>
  );
}
