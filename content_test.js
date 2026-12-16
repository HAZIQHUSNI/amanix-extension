// ============================================
// AMANIX - Complete Production Extension Script
// Local Folder Stickers/GIFs & Malaysian Threat Intelligence Edition
// ============================================

console.log("🛡️ AMANIX: Extension loaded (build v13: report-aligned (12px min text))");

// ============================================
// STORAGE KEYS & LOCAL ASSET CONSTANTS
// ============================================

const SESSION_KEY = 'amanix_session';
const USERDATA_PREFIX = 'amanix_userdata_';

// Map each category to local GIFs stored in your extension's /images folder
const CATEGORY_GIFS = {
  PHONE: chrome.runtime.getURL('sarcastic-smile.gif'),
  EMAIL: chrome.runtime.getURL('sigma-mog-mogged-mogger-peppa-pig.gif'),
  ADDRESS: chrome.runtime.getURL('this-guy-dude-bro.gif'),
  SCHOOL: chrome.runtime.getURL('patrick-durr.gif'),
  FINANCIAL: chrome.runtime.getURL('indian-meme-indian-guy-indian-meme-tuff.gif'),
  IC: chrome.runtime.getURL('shh-woods-tiktok-meme-funnyash.gif'),
  CHECKIN: chrome.runtime.getURL('shhh-dog-dog-dog-reaction-dog-react-silence.gif'),
  USERNAME: chrome.runtime.getURL('havali-s-ngerbob-meme-spongebob-meme-spongebob.gif'),
  BIRTHDAY: chrome.runtime.getURL('side-eye-dog-suspicious-look-suspicious-doubt-dog-doubt.gif'),
  PASSWORD: chrome.runtime.getURL('i-guess-bro-i-guess-bruh-tik-tok-tiktok-tik-tok-meme.gif'),
  INVITATION: chrome.runtime.getURL('uncomfortable.gif'),
  MOSAIC: chrome.runtime.getURL('jonah-hill-no-chill-out-bro-nah-fam.gif')
};

// ============================================
// RUNTIME STATE
// ============================================

let currentSession = null;
let userData = {
  userId: null,
  points: 0,
  streak: 0,
  badges: [],
  totalMasks: 0,
  postsProtected: 0,
  riskyCaught: 0,
  activityLog: [],
  lastActiveDate: null
};

let currentPopup = null;
let popupTimeout = null;
let cooldownTimer = null;
let isCooldownActive = false;

// ============================================
// SESSION & USER DATA MANAGEMENT
// ============================================

async function loadSession() {
  try {
    const result = await chrome.storage.local.get([SESSION_KEY]);
    const session = result[SESSION_KEY];
    if (!session) return null;
    if (Date.now() > session.expiresAt) {
      await chrome.storage.local.remove([SESSION_KEY]);
      return null;
    }
    return session;
  } catch (error) {
    console.error('❌ AMANIX: loadSession failed', error);
    return null;
  }
}

function getUserStorageKey() {
  if (!currentSession || !currentSession.userId) return null;
  return USERDATA_PREFIX + currentSession.userId;
}

async function loadUserData() {
  const key = getUserStorageKey();
  if (!key) return;
  try {
    const result = await chrome.storage.local.get([key]);
    if (result[key]) {
      userData = result[key];
    } else {
      userData = {
        userId: currentSession.userId,
        points: 0,
        streak: 0,
        badges: [],
        totalMasks: 0,
        postsProtected: 0,
        riskyCaught: 0,
        activityLog: [],
        lastActiveDate: null
      };
      await chrome.storage.local.set({ [key]: userData });
    }
    await updateStreak();
  } catch (error) {
    console.error('❌ AMANIX: loadUserData failed', error);
  }
}

// The dashboard can change points (e.g. redeeming a voucher) while this page stays open.
// Always start from the latest saved data, otherwise we write back an old copy of the
// points (160 + 5 = 165 instead of 10 + 5 = 15).
async function refreshUserData() {
  const key = getUserStorageKey();
  if (!key) return;
  try {
    const result = await chrome.storage.local.get([key]);
    if (result[key]) userData = result[key];
  } catch (error) {
    console.error('❌ AMANIX: refreshUserData failed', error);
  }
}

// Keep the in-memory copy in sync whenever the dashboard (or another tab) saves
try {
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area !== 'local') return;
    const key = getUserStorageKey();
    if (key && changes[key] && changes[key].newValue) userData = changes[key].newValue;
  });
} catch (e) { /* extension context not available */ }

async function saveUserData() {
  const key = getUserStorageKey();
  if (!key) return;
  try {
    await chrome.storage.local.set({ [key]: userData });
  } catch (error) {
    console.error('❌ AMANIX: saveUserData failed', error);
  }
}

async function updateStreak() {
  const today = new Date().toDateString();
  const lastDate = userData.lastActiveDate
    ? new Date(userData.lastActiveDate).toDateString()
    : null;
  if (lastDate === today) return;
  const yesterday = new Date();
  yesterday.setDate(yesterday.getDate() - 1);
  if (lastDate === yesterday.toDateString()) {
    userData.streak++;
  } else {
    userData.streak = 1;
  }
  userData.lastActiveDate = new Date().toISOString();
  await saveUserData();
}

// ============================================
// DETECTION PATTERNS & FUNCTIONS
// One set of patterns is used for BOTH detection and masking,
// so anything Amanix flags is also something Amanix can mask.
// ============================================

const invitationPhrases = ["text me", "call me", "dm me", "message me", "pm me", "ws me", "whatsapp me"];

const MONTHS = '(?:jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)';
const WORD = "[\\w'.-]+"; // one word (letters, digits, ' . -)

const PATTERNS = {
  EMAIL: [
    /\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b/g
  ],
  IC: [
    // Malaysian NRIC / MyKad: YYMMDD-PB-####, with or without separators,
    // and also when glued to text (e.g. "ic041223030049")
    /(?<!\d)\d{6}[-.\s]?\d{2}[-.\s]?\d{4}(?!\d)/g
  ],
  FINANCIAL: [
    // 13-19 digit card numbers with optional spaces/dashes
    /(?<!\d)\d(?:[ -]?\d){12,18}(?!\d)/g
  ],
  PHONE: [
    // Malaysian mobile: 01x-xxx xxxx / 01x-xxxx xxxx, also +60 / 60 prefix
    /(?<!\d)(?:\+?60[-.\s]?|0)1[0-9][-.\s]?\d{3,4}[-.\s]?\d{4}(?!\d)/g,
    // Malaysian fixed-line: 03-xxxx xxxx etc.
    /(?<!\d)0[3-9]\d?[-.\s]?\d{3,4}[-.\s]?\d{3,4}(?!\d)/g,
    // International E.164-style numbers
    /\+\d{1,3}(?:[-.\s]?\d{2,5}){2,4}(?!\d)/g
  ],
  ADDRESS: [
    /\b(?:No\.?|Lot)\s*\d+[A-Za-z]?\s*,\s*[\w'.-]+(?:\s+[\w'.-]+){0,4}/gi,
    new RegExp("\\b\\d{1,5}[A-Za-z]?[,\\s]+(?:Jalan|Jln\\.?|Lorong|Lrg\\.?|Taman|Tmn\\.?|Persiaran|Seksyen|Lebuh|Kampung|Kg\\.?)(?:\\s+" + WORD + "){1,4}", "gi"),
    /\b\d{1,5}[-.\s]?\w+\s+(?:Street|Road|Avenue|Drive|Lane)\b/gi
  ],
  SCHOOL: [
    new RegExp("\\b(?:SMK|SK|SRJK|SJK|SMJK|SEKOLAH|KOLEJ|UNIVERSITI|IPTA|IPTS)\\s+" + WORD + "(?:\\s+" + WORD + "){0,3}", "gi"),
    new RegExp("\\b(?:High School|Middle School|Elementary|Academy)\\s+" + WORD + "(?:\\s+" + WORD + "){0,2}", "gi"),
    /\b(?:IIUM|UKM|USM|UTM|UPM|UITM|UNIMAS|UUM)\b/gi,
    /\bUM\b/g // uppercase only, so the word "um" is not flagged
  ],
  // Check-in patterns have 2 groups: (1) the lead-in words, (2) the location
  CHECKIN: [
    new RegExp("(\\bcheck(?:ed|ing)?\\s+in\\s+at\\s+)(" + WORD + "(?:\\s+" + WORD + "){0,2})", "gi"),
    new RegExp("(\\b(?:currently\\s+at|i['’]?m\\s+at|im\\s+at)\\s+)(" + WORD + "(?:\\s+" + WORD + "){0,2})", "gi"),
    new RegExp("(\u{1F4CD}\\s*)(" + WORD + "(?:\\s+" + WORD + "){0,2})", "gu"),
    /(\b(?:at|in)\s+)([A-Z][a-z]+(?:\s+[A-Z][a-z]+)*)\b/g
  ],
  USERNAME: [
    /(?<![\w.])@[A-Za-z0-9_]{3,}/g // not the @ inside an email address
  ],
  BIRTHDAY: [
    new RegExp("\\b(?:birthday|b-?day|born(?:\\s+on)?|dob|d\\.o\\.b\\.?|birth\\s*date)\\s*(?:is|on|:|-)?\\s*\\d{1,2}[\\s/.-]+(?:\\d{1,2}|" + MONTHS + ")[\\s/.-]+\\d{2,4}", "gi"),
    /\b(?:turning|turns)\s+\d{1,2}(?:\s+years?\s+old)?/gi,
    new RegExp("\\b\\d{1,2}(?:st|nd|rd|th)?\\s+" + MONTHS + "\\s+\\d{4}\\b", "gi"),
    /\b\d{1,2}[\/-]\d{1,2}[\/-]\d{2,4}\b/g
  ]
};

const PASSWORD_WORD = /password|passwd|pwd/i;
const PASSWORD_EXCLUSION = /forgot|reset|change|recover|update/i;
// "password is hunter2" / "pwd: hunter2" / "password=hunter2"  -> group 2 is the secret
const PASSWORD_VALUE = /(\b(?:password|passwd|pwd)\b\s*(?:is|was|=|:|-)?\s*)([^\s,;!?]+)/gi;

function matchAny(rules, text) {
  const out = [];
  for (const re of rules) {
    const m = text.match(re);
    if (m) out.push(...m.map(String));
  }
  return out.length ? out : null;
}

function detectPhone(text) {
  // Remove IC numbers first so a 12-digit IC is not also counted as a phone number
  const withoutIC = text.replace(PATTERNS.IC[0], ' ');
  return matchAny(PATTERNS.PHONE, withoutIC);
}
function detectEmail(text)     { return matchAny(PATTERNS.EMAIL, text); }
function detectAddress(text)   { return matchAny(PATTERNS.ADDRESS, text); }
function detectSchool(text)    { return matchAny(PATTERNS.SCHOOL, text); }
function detectIC(text)        { return matchAny(PATTERNS.IC, text); }
function detectCheckIn(text)   { return matchAny(PATTERNS.CHECKIN, text); }
function detectUsername(text)  { return matchAny(PATTERNS.USERNAME, text); }
function detectBirthday(text)  { return matchAny(PATTERNS.BIRTHDAY, text); }
function detectFinancial(text) {
  const matches = matchAny(PATTERNS.FINANCIAL, text);
  if (!matches) return null;
  const real = matches.filter(m => m.replace(/[\s-]/g, '').length >= 13);
  return real.length ? real : null;
}

// ============================================
// MASKING & DOM TEXT REPLACEMENT
// ============================================

function maskText(text) {
  let masked = text;
  const apply = (rules, replacement) => {
    for (const re of rules) masked = masked.replace(re, replacement);
  };

  // Order matters: most specific / longest patterns first.
  apply(PATTERNS.EMAIL, '****@****.com');
  // Digits become * one-for-one (separators like - and spaces are kept):
  //   041223030049 -> ************      0197465012 -> **********      012-3456789 -> ***-*******
  const starDigits = (m) => m.replace(/\d/g, '*');
  apply(PATTERNS.IC, starDigits);
  apply(PATTERNS.FINANCIAL, starDigits);
  apply(PATTERNS.PHONE, starDigits);
  apply(PATTERNS.ADDRESS, '[LOCATION REDACTED]');
  apply(PATTERNS.SCHOOL, '[SCHOOL REDACTED]');
  apply(PATTERNS.BIRTHDAY, '[BIRTHDAY REDACTED]');
  apply(PATTERNS.CHECKIN, (m, lead) => lead + '[LOCATION REDACTED]');
  apply(PATTERNS.USERNAME, '@****');

  // Passwords: hide the secret itself (skipped for "forgot / reset / change..." sentences,
  // exactly like detection)
  if (!PASSWORD_EXCLUSION.test(text)) {
    masked = masked.replace(PASSWORD_VALUE, (m, lead) => lead + '[HIDDEN]');
  }

  // Safety net: any long digit run still left is probably an ID or phone number
  masked = masked.replace(/(?<!\d)\d{6,}(?!\d)/g, '******');

  return masked;
}

function readText(el) {
  if (!el) return '';
  if (el.value !== undefined && el.value !== null) return el.value;
  return el.innerText || el.textContent || '';
}

function sameText(a, b) {
  return a.replace(/\s+/g, ' ').trim() === b.replace(/\s+/g, ' ').trim();
}

const sleep = (ms) => new Promise(r => setTimeout(r, ms));

// Plain <input>/<textarea>. Frameworks like React ignore `el.value = x`,
// so use the browser's native setter and then fire the events.
function setNativeValue(el, value) {
  const proto = el instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
  const setter = Object.getOwnPropertyDescriptor(proto, 'value').set;
  setter.call(el, value);
  el.dispatchEvent(new Event('input', { bubbles: true }));
  el.dispatchEvent(new Event('change', { bubbles: true }));
}

// Rich-text editors (Threads, Reddit use Lexical): these keep their OWN copy of the
// cursor/selection and only learn about a programmatic selection a moment later
// (the async "selectionchange" event). If we type before that, the new text lands at the
// old cursor position and gets APPENDED instead of replacing. So: select all, WAIT, then type.
async function selectAllIn(editor) {
  editor.focus();
  document.execCommand('selectAll', false, null); // selects everything inside this editor
  await sleep(80);                                // let the editor sync its own selection
}

// Types text into the current selection. Editors such as X (Draft.js) and Threads
// (Lexical) mangle raw "\n" inside insertText, so multi-line text is typed line by line
// with a real paragraph break between lines.
async function typeOver(text) {
  const lines = String(text).split('\n');
  for (let i = 0; i < lines.length; i++) {
    if (i > 0) { document.execCommand('insertParagraph', false, null); await sleep(30); }
    if (lines[i]) document.execCommand('insertText', false, lines[i]);
  }
}

function pasteInto(editor, text) {
  const dt = new DataTransfer();
  dt.setData('text/plain', text);
  editor.dispatchEvent(new ClipboardEvent('paste', { clipboardData: dt, bubbles: true, cancelable: true }));
}

async function replaceTextInElementInner(element, newText) {
  if (!element) return false;

  if (element instanceof HTMLInputElement || element instanceof HTMLTextAreaElement) {
    setNativeValue(element, newText);
    return sameText(readText(element), newText);
  }

  let editor = element;
  while (editor && !editor.isContentEditable) editor = editor.parentElement;
  if (!editor) editor = element;

  // Attempt 0 (multi-line text only): select all and paste over it. X's Draft.js editor
  // tracks multi-block selections itself and replaces them correctly on paste, but
  // corrupts its state when the selection is deleted or typed over natively.
  if (newText.includes('\n')) {
    try {
      await selectAllIn(editor);
      pasteInto(editor, newText);
    } catch (e) { /* try next */ }
    await sleep(150);
    if (sameText(readText(editor), newText)) return true;
  }

  // Attempt 1: select all, wait for the editor to see it, type the masked text over it
  try {
    await selectAllIn(editor);
    await typeOver(newText);
  } catch (e) { /* try next */ }
  await sleep(100);
  if (sameText(readText(editor), newText)) return true;

  // Attempt 2: wipe everything first (so nothing can end up doubled), then paste
  try {
    await selectAllIn(editor);
    document.execCommand('delete', false, null);
    await sleep(100);
    pasteInto(editor, newText);
  } catch (e) { /* try next */ }
  await sleep(100);
  if (sameText(readText(editor), newText)) return true;

  // Attempt 3: wipe again, then plain insertText
  try {
    await selectAllIn(editor);
    document.execCommand('delete', false, null);
    await sleep(100);
    await typeOver(newText);
  } catch (e) { /* give up below */ }
  await sleep(100);
  const ok = sameText(readText(editor), newText);
  if (!ok) console.warn('⚠️ AMANIX: could not rewrite this editor automatically');
  return ok;
}

// Amanix's own rewrite must not be stopped by the typing lock below
let amxEditDepth = 0;
async function replaceTextInElement(element, newText) {
  amxEditDepth++;
  try { return await replaceTextInElementInner(element, newText); }
  finally { amxEditDepth--; }
}

// ============================================
// CORE ANALYSIS ENGINE
// ============================================

let warnedStale = false;
function extensionAlive() {
  let alive = false;
  try { alive = !!(chrome.runtime && chrome.runtime.id); } catch (e) { alive = false; }
  if (!alive && !warnedStale) {
    warnedStale = true;
    console.warn('⚠️ AMANIX: extension was reloaded - refresh this page (F5) to use the new version.');
    const note = document.createElement('div');
    note.textContent = '🛡️ Amanix was updated. Please refresh this page (F5).';
    note.className = 'amx-toast amx-toast-warn';
    document.body.appendChild(note);
    setTimeout(() => note.remove(), 6000);
  }
  return alive;
}

function analyzeText(text, targetElement) {
  if (!text || text.trim().length === 0) return;
  if (!extensionAlive()) return;

  let totalPoints = 0;
  let detected = [];
  let explanations = [];
  let newsAlerts = [];
  let selectedGif = CATEGORY_GIFS.MOSAIC;
  let lowCount = 0;

  if (detectPhone(text)) {
    totalPoints += 18;
    detected.push("📱 Phone number");
    explanations.push("😏 Want spam calls at 3 AM and WhatsApp scams? Go ahead, post your phone number for the world!");
    newsAlerts.push("🚨 REALITY CHECK: Over 21 MILLION Malaysian phone numbers have been leaked online. Scammers are already thanking you for making their job easier.");
    selectedGif = CATEGORY_GIFS.PHONE;
    lowCount++;
  }

  if (detectEmail(text)) {
    totalPoints += 15;
    detected.push("📧 Email address");
    explanations.push("😏 Great job! You just invited automated phishing bots straight into your inbox.");
    newsAlerts.push("🚨 HARD STATS: Cybercrime jumped by 109.9% in Malaysia! Bots scrape public emails instantly to hack social media and gaming accounts.");
    selectedGif = CATEGORY_GIFS.EMAIL;
    lowCount++;
  }

  if (detectAddress(text)) {
    totalPoints += 36;
    detected.push("📍 Physical address");
    explanations.push("😏 If you want creepy strangers or stalkers showing up at your front door, be my guest!");
    newsAlerts.push("🚨 PDRM ALERT: Doxxing leads straight to real-world stalking. Over 46% of teens face offline threats after leaking their location online.");
    selectedGif = CATEGORY_GIFS.ADDRESS;
  }

  if (detectSchool(text)) {
    totalPoints += 14;
    detected.push("🏫 School/Campus name");
    explanations.push("😏 Why not just post your daily schedule too, so weirdos know exactly where to find you every afternoon?");
    newsAlerts.push("🚨 UNICEF REPORT: 3 in 10 Malaysian youths face online harassment. Cyberstalkers specifically track school names to map student routes.");
    selectedGif = CATEGORY_GIFS.SCHOOL;
    lowCount++;
  }

  if (detectFinancial(text)) {
    totalPoints += 35;
    detected.push("💰 Financial info");
    explanations.push("😏 Feeling generous today? Because sharing card numbers is the fastest way to empty your bank account.");
    newsAlerts.push("🚨 COMMERCIAL CRIME: Malaysians lost RM2.97 BILLION to online scams in a single year! Your bank balance will be next if you post this.");
    selectedGif = CATEGORY_GIFS.FINANCIAL;
  }

  if (detectIC(text)) {
    totalPoints += 75;
    detected.push("🆔 IC/MyKad number");
    explanations.push("😏 Congratulations! You just handed identity thieves the master key to your entire life.");
    newsAlerts.push("🚨 IDENTITY THEFT: Teenagers are 4x more likely to have identity fraud go undetected for years. Scammers use leaked ICs to buy illegal SIMs and take fake loans!");
    selectedGif = CATEGORY_GIFS.IC;
  }

  if (detectCheckIn(text)) {
    totalPoints += 8;
    detected.push("📍 Real-time check-in");
    explanations.push("😏 Perfect timing! Broadcast to every thief in town that your house is completely empty right now.");
    newsAlerts.push("🚨 CRIME STATS: Local break-in syndicates actively monitor live social media check-ins to select empty houses for robbery.");
    selectedGif = CATEGORY_GIFS.CHECKIN;
    lowCount++;
  }

  if (detectUsername(text)) {
    totalPoints += 5;
    detected.push("👤 @username mention");
    explanations.push("😏 Doxxing yourself is bad enough, but dragging your friends into privacy leaks too?");
    newsAlerts.push("🚨 HARASSMENT ALERT: Mass-tagging handles can expose targeted users to coordinated hate raids and unwanted messaging.");
    selectedGif = CATEGORY_GIFS.USERNAME;
    lowCount++;
  }

  if (detectBirthday(text)) {
    totalPoints += 6;
    detected.push("🎂 Birth date mention");
    explanations.push("😏 Sure, tell the internet your exact birthday so hackers can guess your bank security questions.");
    newsAlerts.push("🚨 SOCIAL ENGINEERING: 68% of security breaches start with personal details posted on social media. Scammers use birthdays to hijack accounts.");
    selectedGif = CATEGORY_GIFS.BIRTHDAY;
    lowCount++;
  }

  const lowerText = text.toLowerCase();
  const hasPassword = PASSWORD_WORD.test(text);
  const hasExclusion = PASSWORD_EXCLUSION.test(text);
  if (hasPassword && !hasExclusion) {
    totalPoints += 20;
    detected.push("🔑 Password mention");
    explanations.push("😏 Why even have a password if you're going to hand it to total strangers on a silver platter?");
    newsAlerts.push("🚨 BOT SCRAPERS: Scraper bots monitor public feeds 24/7. Accounts with plain-text passwords posted get taken over in seconds.");
    selectedGif = CATEGORY_GIFS.PASSWORD;
    lowCount++;
  }

  for (const phrase of invitationPhrases) {
    if (lowerText.includes(phrase)) {
      totalPoints += 15;
      detected.push("💬 Contact invitation");
      explanations.push("😏 Openly begging internet strangers to message you privately? What could possibly go wrong?");
      newsAlerts.push("🚨 PDRM WARNING: Public 'DM/WS me' invitations account for over 80% of youth online grooming, blackmail, and scam cases.");
      selectedGif = CATEGORY_GIFS.INVITATION;
      break;
    }
  }

  if (lowCount >= 3) {
    totalPoints += 10;
    detected.push("🔗 Mosaic privacy risk (+10)");
    newsAlerts.push("🚨 MOSAIC EFFECT: Combining 3+ innocent details (School + Birthday + Phone) gives scammers 80% of what they need to hijack your identity.");
    selectedGif = CATEGORY_GIFS.MOSAIC;
  }

  totalPoints = Math.min(totalPoints, 100);

  let riskLevel = "NO RISK";
  if (totalPoints >= 71) riskLevel = "HIGH";
  else if (totalPoints >= 31) riskLevel = "MEDIUM";
  else if (totalPoints > 0) riskLevel = "LOW";

  if (totalPoints === 0 && targetElement) dismissedPopups.delete(targetElement);

  if (totalPoints > 0) {
    refreshUserData().then(() => {
      userData.riskyCaught++;
      return saveUserData();
    });
    showPopup(
      riskLevel, 
      totalPoints, 
      detected.join(", "), 
      explanations[0] || "😏 If you want to be the next scam victim, be my guest!",
      newsAlerts[0] || "🚨 MALAYSIA SECURITY ALERT: Publicly exposing personal data makes you a prime target for local scam syndicates.",
      selectedGif,
      targetElement
    );
  }
}

// ============================================
// UI RENDERING - POPUP DIALOG
// ============================================

let currentPopupKey = null;

// Closes the popup and cancels BOTH of its timers. Previously, masking/editing removed the popup
// but left its 45-second auto-close timer running, and that old timer later closed the NEXT popup
// (for example the IC popup) after only a few seconds.
let currentBackdrop = null;

// ---- Typing lock: while a warning is open the user cannot type in the post box ----
let lockCleanup = null;
const dismissedPopups = new WeakMap();   // text box -> popup key the user already closed with the X
let editGraceUntil = 0, editGraceTarget = null;  // after "Edit", leave the user alone for a while

function lockEditor(editor, popup) {
  unlockEditor();
  if (!editor) return;
  const undo = [];
  const inField = e => e.target instanceof Node && editor.contains(e.target);

  // plain <input>/<textarea>: read-only is enough (Amanix can still rewrite them in code)
  if (editor instanceof HTMLInputElement || editor instanceof HTMLTextAreaElement) {
    const was = editor.readOnly;
    editor.readOnly = true;
    undo.push(() => { editor.readOnly = was; });
  }

  let hintTimer = null;
  const refuse = e => {
    e.preventDefault();
    e.stopPropagation();
    // let the user know why nothing happens
    popup.classList.remove('amx-shake'); void popup.offsetWidth; popup.classList.add('amx-shake');
    const hint = popup.querySelector('.amx-lock-hint');
    if (hint) {
      hint.style.display = 'block';
      clearTimeout(hintTimer);
      hintTimer = setTimeout(() => { hint.style.display = 'none'; }, 3500);
    }
  };
  const onKey = e => {
    if (amxEditDepth > 0 || !inField(e)) return;
    const k = e.key;
    if (e.ctrlKey || e.metaKey) {
      if (/^[vxzy]$/i.test(k)) refuse(e);          // paste / cut / undo / redo (copy and select-all stay)
    } else if (k.length === 1 || k === 'Backspace' || k === 'Delete' || k === 'Enter' || e.keyCode === 229) {
      refuse(e);
    }
  };
  const onInput = e => { if (amxEditDepth === 0 && inField(e)) refuse(e); };

  // capture phase on window: runs before the page's own editor (Draft.js / Lexical) sees the event
  window.addEventListener('keydown', onKey, true);
  for (const type of ['beforeinput', 'paste', 'cut', 'drop', 'compositionstart']) {
    window.addEventListener(type, onInput, true);
  }
  undo.push(() => {
    window.removeEventListener('keydown', onKey, true);
    for (const type of ['beforeinput', 'paste', 'cut', 'drop', 'compositionstart']) {
      window.removeEventListener(type, onInput, true);
    }
    clearTimeout(hintTimer);
  });
  lockCleanup = () => undo.forEach(fn => fn());
}

function unlockEditor() {
  if (lockCleanup) { lockCleanup(); lockCleanup = null; }
}

function closePopup() {
  if (popupTimeout) { clearTimeout(popupTimeout); popupTimeout = null; }
  if (cooldownTimer) { clearInterval(cooldownTimer); cooldownTimer = null; }
  if (currentPopup) { currentPopup.remove(); currentPopup = null; }
  if (currentBackdrop) { currentBackdrop.remove(); currentBackdrop = null; }
  if (popupAnchorCleanup) { popupAnchorCleanup(); popupAnchorCleanup = null; }
  unlockEditor();
  currentPopupKey = null;
}

// ---- Popup placement: directly under the text box, centred on it ----
let popupAnchorCleanup = null;
const POPUP_GAP = 10;      // space between the box and the popup
const POPUP_MARGIN = 12;   // minimum space to the screen edge
const POPUP_MIN_FIT = 200; // least free height worth showing a (scrolling) popup in
const POPUP_COMFY = 320;   // free height under the whole composer that is good enough to use

// The area to stay clear of: the whole composer (text + toolbar + Post button) when it can be
// found, otherwise just the text field. We walk up while the parent is still a reasonably small
// box that contains only this one text field.
function getAnchorRect(target) {
  let node = target;
  let best = target.getBoundingClientRect();
  for (let i = 0; i < 8 && node.parentElement && node.parentElement !== document.body; i++) {
    const parent = node.parentElement;
    const r = parent.getBoundingClientRect();
    if (r.height > 360 || r.width > 800) break;
    if (parent.querySelectorAll('input[type="text"], textarea, [contenteditable="true"]').length > 1) break;
    best = r;
    node = parent;
  }
  return best;
}

// Fixed-position placement. Always the full popup (nothing removed): it goes directly under the
// post box, centred on it. If the room under the box is short the popup scrolls inside itself
// (buttons stay pinned). Order of preference:
//   1. under the whole composer (text + toolbar + Post button)
//   2. under the text field itself, when the composer sits too low on screen (e.g. Threads' popup
//      composer), so the typed text stays visible
//   3. above the composer, only if there is no usable room below at all
//   4. centred on screen (no text box found)
function placePopup(popup, target) {
  if (!popup.isConnected) return;
  const vw = window.innerWidth, vh = window.innerHeight;
  const width = Math.min(460, vw - 2 * POPUP_MARGIN);
  popup.style.width = width + 'px';

  const centre = () => {
    popup.classList.remove('amx-anchored');
    popup.style.top = popup.style.left = popup.style.maxHeight = '';
    if (currentBackdrop) currentBackdrop.style.display = '';
  };
  if (!target || !target.isConnected) return centre();

  const box = getAnchorRect(target);
  const field = target.getBoundingClientRect();
  const onScreen = r => r.width > 0 && r.height > 0 && r.bottom > 0 && r.top < vh;
  if (!onScreen(box) || !onScreen(field)) return centre();

  popup.classList.add('amx-anchored');
  // full content height (scrollHeight ignores max-height clipping) + borders, measured without
  // changing any style, so a user's scroll position inside the popup is never disturbed
  const natural = popup.scrollHeight + (popup.offsetHeight - popup.clientHeight);

  const freeBelow = r => vh - r.bottom - POPUP_GAP - POPUP_MARGIN;
  let top, room;
  if (freeBelow(box) >= Math.min(natural, POPUP_COMFY)) {
    top = box.bottom + POPUP_GAP;  room = freeBelow(box);
  } else if (freeBelow(field) >= POPUP_MIN_FIT) {
    top = field.bottom + POPUP_GAP; room = freeBelow(field);
  } else if (box.top - POPUP_GAP - POPUP_MARGIN >= POPUP_MIN_FIT) {
    const above = box.top - POPUP_GAP - POPUP_MARGIN;
    room = above;
    top = box.top - POPUP_GAP - Math.min(natural, above);
  } else return centre();

  room = Math.min(room, natural);
  let left = box.left + box.width / 2 - width / 2;            // centred on the post box
  left = Math.max(POPUP_MARGIN, Math.min(left, vw - width - POPUP_MARGIN));

  // only touch styles that actually changed, and keep the scroll position
  const keepScroll = popup.scrollTop;
  const set = (prop, val) => { if (popup.style[prop] !== val) popup.style[prop] = val; };
  set('maxHeight', Math.floor(room) + 'px');
  set('top', Math.round(top) + 'px');
  set('left', Math.round(left) + 'px');
  if (popup.scrollTop !== keepScroll) popup.scrollTop = keepScroll;
  if (currentBackdrop) currentBackdrop.style.display = 'none';  // keep the user's post fully visible
}

function anchorPopup(popup, target) {
  const update = () => placePopup(popup, target);
  // scrolling INSIDE the popup must never trigger a re-position (it used to reset the scroll)
  const onScroll = e => { if (!popup.contains(e.target)) update(); };
  update();
  window.addEventListener('resize', update);
  window.addEventListener('scroll', onScroll, true);

  // Some pages (modals such as Threads' composer) lock scrolling and swallow wheel/touch events.
  // Scroll the popup ourselves so it always works.
  const onWheel = e => {
    e.stopPropagation();
    if (popup.scrollHeight <= popup.clientHeight) return;
    const unit = e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? popup.clientHeight : 1;
    popup.scrollTop += e.deltaY * unit;
    e.preventDefault();
  };
  const stop = e => e.stopPropagation();
  popup.addEventListener('wheel', onWheel, { passive: false });
  popup.addEventListener('touchmove', stop, { passive: true });
  popup.addEventListener('touchstart', stop, { passive: true });
  let ro = null;
  if (typeof ResizeObserver !== 'undefined') {
    ro = new ResizeObserver(update);
    ro.observe(popup);
    if (target) ro.observe(target);
  }
  const tick = setInterval(() => {
    if (target && !target.isConnected) { closePopup(); return; }   // post sent / dialog closed
    update();
  }, 500);   // catches the page re-flowing without a scroll
  popupAnchorCleanup = () => {
    window.removeEventListener('resize', update);
    window.removeEventListener('scroll', onScroll, true);
    if (ro) ro.disconnect();
    clearInterval(tick);
  };
}

function showPopup(riskLevel, totalScore, detectedItems, explanation, newsAlert, reactionGif, targetElement) {
  // Same warning already on screen (e.g. the page fired another input event):
  // keep it, so the 10-second cooldown is not restarted every time.
  const popupKey = riskLevel + '|' + totalScore + '|' + detectedItems;
  if (currentPopup && currentPopup.isConnected && currentPopupKey === popupKey) return;

  // The user already closed this exact warning with the X, or just pressed Edit: do not nag
  if (targetElement && dismissedPopups.get(targetElement) === popupKey) return;
  if (targetElement && editGraceTarget === targetElement && Date.now() < editGraceUntil) return;

  closePopup();

  const popup = document.createElement("div");
  popup.className = `amx-popup amanix-popup amanix-${riskLevel.toLowerCase()}`;
  popup.setAttribute("role", "alertdialog");

  let riskBadgeClass = "risk-green";
  if (riskLevel === "MEDIUM") riskBadgeClass = "risk-orange";
  if (riskLevel === "HIGH") riskBadgeClass = "risk-red";

  let buttonsHTML = '';
  if (riskLevel === 'HIGH') {
    buttonsHTML = `
      <button class="amx-btn amx-btn-wait cooldown-btn" disabled>⏱️ Think Carefully (10s)</button>
      <button class="amx-btn amx-btn-primary mask-btn" disabled>🛡️ Save Yourself (Mask It)</button>
      <button class="amx-btn amx-btn-secondary edit-btn" disabled>✏️ Fix This Mistake</button>
      <button class="amx-link why-btn">🤡 Want to be the next victim?</button>
    `;
  } else {
    buttonsHTML = `
      <button class="amx-btn amx-btn-primary mask-btn">🛡️ Mask It Now</button>
      <button class="amx-btn amx-btn-secondary edit-btn">✏️ Edit Post</button>
      <button class="amx-link why-btn">⚠️ Why is this reckless?</button>
    `;
  }

  // LOW / MEDIUM can be closed (ignored) with the X; HIGH has none and must be dealt with
  const closeHTML = riskLevel === 'HIGH' ? '' :
    `<div class="amx-closebar"><button class="amx-close" type="button" aria-label="Close and ignore this warning" title="Ignore">×</button></div>`;

  popup.innerHTML = `
    ${closeHTML}
    <div class="amx-head">
      <span class="amx-badge ${riskBadgeClass}">🚨 ${riskLevel} RECKLESSNESS LEVEL</span>
      <span class="amx-score">Danger Score: <strong>${totalScore}/100</strong></span>
    </div>
    <div class="amx-meter"><div class="amx-meter-fill" style="width:${Math.max(0, Math.min(100, totalScore))}%"></div></div>

    <div class="amx-sticker">
      <img class="amx-sticker-img" src="${reactionGif}" alt="Reaction sticker" />
      <div class="amx-quote">"Bro... are you seriously exposing your ${detectedItems} to the entire internet?" 💀</div>
    </div>

    <div class="amx-detected">⚠️ Dangerously Exposed: ${detectedItems}</div>

    <div class="amx-box amx-box-red">${explanation}</div>
    <div class="amx-box amx-box-blue">${newsAlert}</div>
    <div class="amx-box amx-box-grey">
      <span class="amx-box-label">After masking</span>
      <div class="amx-preview-text"></div>
    </div>

    <div class="amx-lock-hint" style="display:none">🔒 Typing is paused. Choose an option below to continue.</div>
    <div class="amx-actions">${buttonsHTML}</div>

    <div class="amx-foot">
      <span>🏆 Brainpower Rating: ${userData.points} pts</span>
      <span>🔥 Survival Streak: ${userData.streak} days</span>
    </div>
  `;

  // Masked preview (set as plain text, never as HTML). The popup sits in the middle of the screen
  // and can cover the post box, so show what the post will look like after masking.
  try {
    let preview = maskText(readText(targetElement)).trim();
    if (preview.length > 180) preview = preview.slice(0, 180) + '…';
    popup.querySelector('.amx-preview-text').textContent = preview;
  } catch (e) { /* preview is optional */ }

  // If the sticker cannot load (e.g. the page was open while the extension reloaded), hide it
  const stickerImg = popup.querySelector('.amx-sticker-img');
  if (stickerImg) {
    stickerImg.addEventListener('error', () => {
      const box = stickerImg.closest('.amx-sticker');
      if (box) stickerImg.remove();
    });
  }

  // Dim layer behind the popup (does not block clicks)
  currentBackdrop = document.createElement("div");
  currentBackdrop.className = "amx-backdrop";
  document.body.appendChild(currentBackdrop);

  document.body.appendChild(popup);
  currentPopup = popup;
  currentPopupKey = popupKey;
  anchorPopup(popup, targetElement);
  lockEditor(targetElement, popup);

  const closeBtn = popup.querySelector('.amx-close');
  if (closeBtn) {
    closeBtn.onclick = () => {
      // ignoring: +0 points, no penalty (report, Gamification Rules)
      if (targetElement) dismissedPopups.set(targetElement, popupKey);
      closePopup();
      try { targetElement.focus(); } catch (e) { /* ignore */ }
    };
  }

  const maskBtn = popup.querySelector('.mask-btn');
  if (maskBtn) {
    maskBtn.onclick = async () => {
      const text = readText(targetElement);
      const masked = maskText(text);
      await replaceTextInElement(targetElement, masked);

      const pointsEarned = riskLevel === 'HIGH' ? 15 : riskLevel === 'MEDIUM' ? 10 : 5;
      await refreshUserData();
      userData.points += pointsEarned;
      userData.totalMasks++;
      userData.postsProtected++;
      userData.activityLog.unshift({
        action: `Masked ${detectedItems}`,
        points: pointsEarned,
        risk: riskLevel,
        timestamp: new Date().toISOString()
      });

      await checkAndAwardBadges();
      await saveUserData();

      closePopup();
      showGamificationReward(pointsEarned, riskLevel);
      postBoxDispatch(targetElement);
    };
  }

  const editBtn = popup.querySelector('.edit-btn');
  if (editBtn) {
    editBtn.onclick = async () => {
      // 20 seconds to fix the text without the warning popping straight back up
      editGraceTarget = targetElement;
      editGraceUntil = Date.now() + 20000;
      closePopup();
      targetElement.focus();

      await refreshUserData();
      userData.points += 5;
      userData.activityLog.unshift({
        action: `Edited post (${detectedItems})`,
        points: 5,
        risk: riskLevel,
        timestamp: new Date().toISOString()
      });

      await saveUserData();
      showGamificationReward(5, riskLevel);
    };
  }

  const whyBtn = popup.querySelector('.why-btn');
  if (whyBtn) {
    whyBtn.onclick = () => showWhyPopup(detectedItems, explanation, newsAlert);
  }

  if (riskLevel === 'HIGH') {
    let cooldownSeconds = 10;
    isCooldownActive = true;

    const cooldownBtn = popup.querySelector('.cooldown-btn');
    const maskBtnHigh = popup.querySelector('.mask-btn');
    const editBtnHigh = popup.querySelector('.edit-btn');

    cooldownTimer = setInterval(() => {
      cooldownSeconds--;
      if (cooldownBtn) cooldownBtn.textContent = `⏱️ Think Carefully (${cooldownSeconds}s)`;

      if (cooldownSeconds <= 0) {
        clearInterval(cooldownTimer);
        isCooldownActive = false;
        if (cooldownBtn) cooldownBtn.remove();
        if (maskBtnHigh) {
          maskBtnHigh.disabled = false;
          maskBtnHigh.style.opacity = '1';
          maskBtnHigh.style.cursor = 'pointer';
        }
        if (editBtnHigh) {
          editBtnHigh.disabled = false;
          editBtnHigh.style.opacity = '1';
          editBtnHigh.style.cursor = 'pointer';
        }
      }
    }, 1000);
  }

  // HIGH risk stays until the user chooses Mask / Edit. LOW and MEDIUM tidy themselves up after 2 minutes.
  if (riskLevel !== 'HIGH') {
    popupTimeout = setTimeout(() => {
      if (currentPopup === popup) {
        if (targetElement) dismissedPopups.set(targetElement, popupKey);
        closePopup();
      }
    }, 120000);
  }
}

// ============================================
// GAMIFICATION & REWARDS
// ============================================

async function checkAndAwardBadges() {
  const badges = [
    { name: 'Privacy Novice', points: 50 },
    { name: 'Location Guard', points: 200 },
    { name: 'Phone Guardian', points: 400 },
    { name: 'Smart Sharer', points: 750 }
  ];
  for (const badge of badges) {
    if (userData.points >= badge.points && !userData.badges.includes(badge.name)) {
      userData.badges.push(badge.name);
    }
  }
}

async function showGamificationReward(pointsEarned, riskLevel) {
  const reward = document.createElement('div');
  reward.className = 'amx-toast';
  reward.innerHTML = `
    <div class="amx-toast-title">🛡️ Wise Choice! +${pointsEarned} pts</div>
    <div class="amx-toast-text">You avoided becoming today's cybercrime statistic. Total Score: <strong>${userData.points} pts</strong></div>
  `;
  document.body.appendChild(reward);
  setTimeout(() => reward.remove(), 4000);
}

// ============================================
// DEEP-DIVE MODAL
// ============================================

function showWhyPopup(detectedItems, explanation, newsAlert) {
  const modal = document.createElement('div');
  modal.className = 'amx-modal';
  modal.innerHTML = `
    <div class="amx-modal-card" role="dialog">
      <h3>🤡 So You Want To Be The Next Victim?</h3>
      <p><strong>You were about to leak:</strong> <span>${detectedItems}</span></p>
      <div class="amx-box amx-box-red">${explanation}</div>
      <div class="amx-box amx-box-blue">${newsAlert}</div>
      <button class="amx-btn amx-btn-danger close-modal-btn">Okay Fine, Protect My Data!</button>
    </div>
  `;
  document.body.appendChild(modal);
  modal.querySelector('.close-modal-btn').onclick = () => modal.remove();
  modal.addEventListener('click', (e) => { if (e.target === modal) modal.remove(); });
}

// ============================================
// MONITORING LOOP
// ============================================

function postBoxDispatch(targetElement) {
  if (targetElement) {
    targetElement.dispatchEvent(new Event('input', { bubbles: true }));
  }
}

function findTextInputs() {
  const selectors = ['input[type="text"]', 'textarea', '[contenteditable="true"]'];
  const inputs = [];
  for (const selector of selectors) {
    document.querySelectorAll(selector).forEach(el => {
      if (el.offsetHeight > 0) inputs.push(el);
    });
  }
  return inputs;
}

async function init() {
  currentSession = await loadSession();
  if (!currentSession) {
    console.log('⚠️ AMANIX: User not logged in — detection disabled');
    return;
  }
  await loadUserData();
  console.log('🛡️ AMANIX: Threat monitoring active for user', currentSession.username);
  startMonitoring();
}

function startMonitoring() {
  setInterval(() => {
    findTextInputs().forEach(input => {
      if (input.hasAttribute('data-amanix-listening')) return;
      input.setAttribute('data-amanix-listening', 'true');

      let timer;
      input.addEventListener('input', async () => {
        clearTimeout(timer);
        timer = setTimeout(async () => {
          const text = input.value || input.innerText;
          if (!text) return;

          if (!currentSession) {
            currentSession = await loadSession();
            if (!currentSession) return;
            await loadUserData();
          }
          analyzeText(text, input);
        }, 500);
      });
    });
  }, 2000);
}

init();