/**
 * Vector illustrations of the weekly badges: the block creature from the PersonalAnalytics logo in a
 * costume per badge. The body is the logo's blocks; each badge adds a background color, props in
 * front of or behind the creature, and sometimes closed eyes or hidden feet.
 *
 * Coordinates are the logo's (1024 × 1024). The badge shows a circle around the creature.
 */
import type { WeeklyBadgeId } from './weeklyBadges';

const INK = '#2e2550';
const OUTLINE = `stroke="${INK}" stroke-width="14" stroke-linejoin="round" stroke-linecap="round"`;
const THIN = `stroke="${INK}" stroke-width="9" stroke-linejoin="round" stroke-linecap="round"`;
const VIEW_BOX = '102 50 940 940';
const CENTER = { x: 572, y: 520, r: 470 };

/** The logo's body blocks, without eyes and feet. */
const BODY = `
<path d="M424.48 468.016H275.735V616.761H424.48Z" fill="#62B9ED"/>
<path d="M572.84 468.016H424.094V616.761H572.84Z" fill="#6ECFE6"/>
<path d="M721.584 468.016H572.839V616.761H721.584Z" fill="#62B9ED"/>
<path d="M869.944 467.623H721.199V616.387H869.944Z" fill="#4F98F8"/>
<path d="M572.84 319.271H424.094V468.016H572.84Z" fill="#74DAE2"/>
<path d="M721.584 319.271H572.839V468.016H721.584Z" fill="#6ECFE6"/>
<path d="M572.84 616.375H424.094V765.12H572.84Z" fill="#62B9ED"/>
<path d="M721.584 616.375H572.839V765.12H721.584Z" fill="#4F98F8"/>
<path d="M817.536 616.376H721.199V712.713H817.536Z" fill="#4382FF"/>
<path d="M424.094 616.376H327.757V712.713H424.094Z" fill="#4F98F8"/>
<path d="M817.536 371.293H721.199V467.63H817.536Z" fill="#62B9ED"/>`;

const FEET = `
<path d="M542.782 897.295H418.699V861.458H506.944V765.12H542.782Z" fill="#424C66"/>
<path d="M723.125 897.295H598.657V765.12H634.495V861.458H723.125Z" fill="#424C66"/>`;

const EYES_OPEN = `
<path d="M721.199 468.016H660.313V616.761H721.199Z" fill="#fff"/>
<path d="M721.585 535.452H689.601V616.375H721.585Z" fill="#424C66"/>
<path d="M572.454 468.016H512.339V616.761H572.454Z" fill="#fff"/>
<path d="M572.839 535.452H540.855V616.375H572.839Z" fill="#424C66"/>`;

const EYES_CLOSED = `
<path d="M516 560 q28 30 56 0" fill="none" ${OUTLINE}/>
<path d="M664 560 q28 30 56 0" fill="none" ${OUTLINE}/>`;

const SUNGLASSES = `
<path d="M492 482h110v70q0 40 -55 40t-55 -40z" fill="${INK}"/>
<path d="M642 482h110v70q0 40 -55 40t-55 -40z" fill="${INK}"/>
<path d="M602 500h40" ${OUTLINE}/>
<path d="M510 500l30 -6" stroke="#fff" stroke-width="10" stroke-linecap="round" opacity=".6"/>
<path d="M660 500l30 -6" stroke="#fff" stroke-width="10" stroke-linecap="round" opacity=".6"/>`;

function block(x: number, y: number, size: number, color: string, rotate = 0): string {
  const transform = rotate ? ` transform="rotate(${rotate} ${x + size / 2} ${y + size / 2})"` : '';
  return `<rect x="${x}" y="${y}" width="${size}" height="${size}" fill="${color}"${transform}/>`;
}

function sparkle(x: number, y: number, r: number, color = '#ffc94d'): string {
  const k = r * 0.28;
  return `<path d="M${x} ${y - r} L${x + k} ${y - k} L${x + r} ${y} L${x + k} ${y + k} L${x} ${y + r} L${x - k} ${y + k} L${x - r} ${y} L${x - k} ${y - k}Z" fill="${color}" ${THIN}/>`;
}

function heart(x: number, y: number, size: number, color: string): string {
  const s = size / 2;
  return `<path d="M${x} ${y + s} C${x - 2 * s} ${y - s / 2} ${x - s} ${y - 1.6 * s} ${x} ${y - s / 2} C${x + s} ${y - 1.6 * s} ${x + 2 * s} ${y - s / 2} ${x} ${y + s}Z" fill="${color}" ${THIN}/>`;
}

function note(x: number, y: number, color = INK): string {
  return `<ellipse cx="${x}" cy="${y}" rx="22" ry="17" fill="${color}" transform="rotate(-20 ${x} ${y})"/><path d="M${x + 19} ${y - 4}V${y - 90}l36 18" fill="none" stroke="${color}" stroke-width="9" stroke-linecap="round" stroke-linejoin="round"/>`;
}

/** A wave filling the circle below `y`. */
function wave(y: number, color: string, outline = true): string {
  const crests = Array.from({ length: 7 }, () => 'q60 -40 120 0').join(' ');
  return `<path d="M130 ${y} ${crests} V960 H130Z" fill="${color}" ${outline ? OUTLINE : ''}/>`;
}

interface BadgeArt {
  background: string;
  /** Drawn behind the creature. */
  behind?: string;
  /** Drawn in front of the creature. */
  front?: string;
  eyes?: 'open' | 'closed' | 'none';
  /** Leave out the feet (e.g. hidden in water or behind something). */
  hideFeet?: boolean;
}

const ART: Record<WeeklyBadgeId, BadgeArt> = {
  'ai-wizard': {
    background: '#ece6ff',
    front: `
<path d="M862 520 L890 356" stroke="${INK}" stroke-width="26" stroke-linecap="round"/>
<path d="M862 520 L890 356" stroke="#a0693f" stroke-width="12" stroke-linecap="round"/>
<path d="M817.536 467.63H721.199V371.293H817.536Z" fill="#62B9ED"/>
${block(836, 470, 56, '#4382FF')}
${sparkle(892, 320, 46)}
${block(820, 262, 24, '#ffc94d')}${block(936, 404, 18, '#ffc94d')}${block(800, 318, 16, '#b9a6ff')}
<path d="M418 316 L548 170 Q574 132 618 152 Q588 162 592 192 L728 316 Z" fill="#7c5ce0" ${OUTLINE}/>
<ellipse cx="572" cy="318" rx="190" ry="32" fill="#6247c9" ${OUTLINE}/>
${sparkle(566, 250, 30)}
${block(628, 262, 18, '#ffc94d')}${block(498, 256, 14, '#ffc94d')}
${block(300, 300, 40, '#74DAE2')}${block(262, 400, 26, '#62B9ED')}`
  },
  'web-surfer': {
    background: '#d9f6f1',
    hideFeet: true,
    behind: `<circle cx="300" cy="280" r="60" fill="#ffd25e"/>${block(820, 220, 30, '#ffffff')}${block(870, 270, 20, '#ffffff')}`,
    front: `
<ellipse cx="572" cy="770" rx="320" ry="46" fill="#f08a3e" ${OUTLINE} transform="rotate(-6 572 770)"/>
<path d="M300 790 l540 -56" stroke="#fff" stroke-width="12" opacity=".7"/>
${wave(820, '#2bb5a3')}
<path d="M150 830 q60 -40 120 0 q60 -40 120 0" fill="none" stroke="#fff" stroke-width="16" stroke-linecap="round" opacity=".8"/>
${block(860, 640, 26, '#ffffff')}${block(240, 690, 20, '#ffffff')}${block(900, 700, 16, '#b8f0e6')}`
  },
  influencer: {
    background: '#fde4ee',
    front: `
<rect x="815" y="228" width="120" height="200" rx="22" fill="${INK}" transform="rotate(12 875 328)"/>
<rect x="832" y="250" width="86" height="150" rx="10" fill="#ffd1e1" transform="rotate(12 875 328)"/>
${heart(872, 330, 54, '#e0487a')}
${block(721, 371, 96, '#62B9ED')}${block(800, 420, 52, '#4382FF')}
${heart(300, 300, 60, '#f472a6')}${heart(400, 200, 40, '#e0487a')}${heart(760, 190, 46, '#f472a6')}`
  },
  'deep-diver': {
    background: '#a9d8f5',
    behind: `<path d="M152 260 q140 -40 280 0 t280 0 t280 0" fill="none" stroke="#d3ecfb" stroke-width="18" opacity=".8"/>
<circle cx="300" cy="380" r="26" fill="none" stroke="#fff" stroke-width="9"/><circle cx="260" cy="300" r="16" fill="none" stroke="#fff" stroke-width="8"/><circle cx="330" cy="240" r="11" fill="none" stroke="#fff" stroke-width="7"/>`,
    front: `
<path d="M424 520 H475" ${OUTLINE}/>
<rect x="475" y="455" width="290" height="160" rx="50" fill="#d9f2ff" fill-opacity=".55" ${OUTLINE}/>
<path d="M770 520 Q830 520 830 440 V230" fill="none" stroke="${INK}" stroke-width="44" stroke-linecap="round"/>
<path d="M770 520 Q830 520 830 440 V230" fill="none" stroke="#f59e0b" stroke-width="26" stroke-linecap="round"/>
${block(900, 330, 22, '#ffffff')}${block(880, 260, 16, '#ffffff')}`
  },
  'code-whisperer': {
    background: '#dcf0fb',
    behind: `<text x="700" y="270" font-family="Consolas, Menlo, monospace" font-weight="700" font-size="120" fill="#0284c7">&lt;/&gt;</text>`,
    front: `
<path d="M210 880 C200 760 340 760 330 660 C320 560 210 560 230 470" fill="none" stroke="${INK}" stroke-width="72" stroke-linecap="round"/>
<path d="M210 880 C200 760 340 760 330 660 C320 560 210 560 230 470" fill="none" stroke="#22c55e" stroke-width="50" stroke-linecap="round"/>
<ellipse cx="250" cy="430" rx="62" ry="46" fill="#22c55e" ${OUTLINE}/>
<circle cx="270" cy="418" r="10" fill="${INK}"/>
<path d="M310 440 l40 6 m-40 -6 l36 -16" stroke="#e11d48" stroke-width="8" stroke-linecap="round"/>
${block(230, 300, 22, '#0284c7')}`
  },
  chatterbox: {
    background: '#fde3e3',
    front: `
<path d="M210 200 h200 a30 30 0 0 1 30 30 v80 a30 30 0 0 1 -30 30 h-120 l-40 40 v-40 h-40 a30 30 0 0 1 -30 -30 v-80 a30 30 0 0 1 30 -30z" fill="#fff" ${OUTLINE}/>
<circle cx="260" cy="270" r="13" fill="${INK}"/><circle cx="310" cy="270" r="13" fill="${INK}"/><circle cx="360" cy="270" r="13" fill="${INK}"/>
<path d="M760 160 h160 a30 30 0 0 1 30 30 v70 a30 30 0 0 1 -30 30 h-30 v40 l-40 -40 h-90 a30 30 0 0 1 -30 -30 v-70 a30 30 0 0 1 30 -30z" fill="#e0484f" ${OUTLINE}/>
${heart(840, 228, 50, '#ffffff')}
<path d="M860 380 h90 a24 24 0 0 1 24 24 v50 a24 24 0 0 1 -24 24 h-90 a24 24 0 0 1 -24 -24 v-50 a24 24 0 0 1 24 -24z" fill="#ffd25e" ${OUTLINE}/>
<path d="M870 430 h70" ${THIN}/>`
  },
  'inbox-wrangler': {
    background: '#ece3fb',
    front: `
<path d="M817 400 C860 360 860 320 850 290" fill="none" stroke="#b07a3f" stroke-width="12" stroke-linecap="round"/>
<ellipse cx="850" cy="230" rx="100" ry="56" fill="none" stroke="#b07a3f" stroke-width="14"/>
<rect x="800" y="200" width="100" height="66" rx="6" fill="#fff" ${THIN} transform="rotate(-8 850 233)"/>
<path d="M802 206 l48 34 l48 -40" fill="none" ${THIN} transform="rotate(-8 850 233)"/>
<path d="M455 320 Q450 200 525 205 Q572 240 619 205 Q694 200 689 320 Z" fill="#9a6a3a" ${OUTLINE}/>
<path d="M458 290 H686" stroke="#5b3a1d" stroke-width="22"/>
<path d="M330 322 Q572 270 814 322 Q790 360 572 352 Q354 360 330 322Z" fill="#b07a3f" ${OUTLINE}/>
<rect x="260" y="360" width="80" height="54" rx="6" fill="#fff" ${THIN} transform="rotate(12 300 387)"/>
<path d="M262 366 l38 28 l38 -32" fill="none" ${THIN} transform="rotate(12 300 387)"/>`
  },
  'meeting-marathoner': {
    background: '#efe7ff',
    front: `
<path d="M845 430 L890 320" stroke="${INK}" stroke-width="40" stroke-linecap="round"/>
<path d="M845 430 L890 320" stroke="#6b7280" stroke-width="22" stroke-linecap="round"/>
<circle cx="902" cy="285" r="50" fill="#9ca3af" ${OUTLINE}/>
<path d="M870 270 h64 M866 296 h72" stroke="${INK}" stroke-width="6"/>
${block(721, 371, 96, '#62B9ED')}${block(800, 410, 56, '#4382FF')}
${block(240, 260, 30, '#8b5cf6', 20)}${block(330, 190, 24, '#f59e0b', -15)}${block(700, 200, 26, '#ec4899', 30)}${block(260, 400, 22, '#22c55e', 10)}${block(470, 230, 20, '#0ea5e9', -30)}`
  },
  wordsmith: {
    background: '#d9f3ef',
    hideFeet: true,
    front: `
<rect x="300" y="720" width="520" height="160" rx="10" fill="#fbf1d6" ${OUTLINE}/>
<rect x="270" y="705" width="50" height="190" rx="25" fill="#ead9ad" ${OUTLINE}/>
<rect x="800" y="705" width="50" height="190" rx="25" fill="#ead9ad" ${OUTLINE}/>
<path d="M360 770 h300 M360 810 h380 M360 850 h220" stroke="#b8a77a" stroke-width="10" stroke-linecap="round"/>
<path d="M900 330 L700 760" stroke="${INK}" stroke-width="56" stroke-linecap="round"/>
<path d="M900 330 L700 760" stroke="#1e3a8a" stroke-width="36" stroke-linecap="round"/>
<path d="M712 734 L690 800 L740 754Z" fill="#f5c542" ${THIN}/>
${block(250, 300, 24, '#0f9a8a')}${block(320, 230, 18, '#0f9a8a')}`
  },
  'master-planner': {
    background: '#feecd9',
    hideFeet: true,
    front: `
<path d="M280 690 L460 660 L640 700 L860 660 L860 900 L640 940 L460 900 L280 930Z" fill="#fbe7bd" ${OUTLINE}/>
<path d="M460 660 V900 M640 700 V940" stroke="#d9bf86" stroke-width="10"/>
<path d="M330 860 C400 760 520 840 580 780 S720 760 760 740" fill="none" stroke="#b45309" stroke-width="11" stroke-dasharray="4 26" stroke-linecap="round"/>
<path d="M745 715 l40 40 m0 -40 l-40 40" stroke="#e11d48" stroke-width="16" stroke-linecap="round"/>
<circle cx="270" cy="300" r="70" fill="#fff" ${OUTLINE}/>
<path d="M270 250 L285 300 L270 350 L255 300Z" fill="#e11d48"/>`
  },
  'pixel-picasso': {
    background: '#dcf5e3',
    front: `
<ellipse cx="560" cy="318" rx="180" ry="52" fill="#e11d48" ${OUTLINE}/>
<path d="M560 266 v-30" ${OUTLINE}/>
<path d="M200 560 C190 470 300 440 360 480 C400 510 360 540 380 570 C400 610 330 650 270 640 C230 632 205 600 200 560Z" fill="#f5deb3" ${OUTLINE}/>
<circle cx="250" cy="520" r="18" fill="#e11d48"/><circle cx="300" cy="500" r="18" fill="#2563eb"/><circle cx="250" cy="585" r="18" fill="#16a34a"/><circle cx="305" cy="600" r="16" fill="#f59e0b"/>
<path d="M860 440 L930 250" stroke="${INK}" stroke-width="26" stroke-linecap="round"/>
<path d="M860 440 L930 250" stroke="#a0693f" stroke-width="12" stroke-linecap="round"/>
<path d="M918 270 l28 -64 l14 6 l-14 70z" fill="#e11d48" ${THIN}/>
${block(721, 371, 96, '#62B9ED')}${block(820, 420, 52, '#4382FF')}`
  },
  'file-librarian': {
    background: '#f6ecd9',
    hideFeet: true,
    front: `
<circle cx="542" cy="545" r="66" fill="#fff" fill-opacity=".25" ${OUTLINE}/>
<circle cx="692" cy="545" r="66" fill="#fff" fill-opacity=".25" ${OUTLINE}/>
<path d="M608 540 h18" ${OUTLINE}/>
<rect x="330" y="800" width="500" height="80" rx="10" fill="#f59e0b" ${OUTLINE}/>
<rect x="360" y="730" width="460" height="80" rx="10" fill="#2563eb" ${OUTLINE}/>
<rect x="340" y="660" width="470" height="80" rx="10" fill="#e11d48" ${OUTLINE}/>
<path d="M370 660 v-24 h90 l16 24" fill="#e11d48" ${OUTLINE}/>`
  },
  'night-owl': {
    background: '#25215c',
    behind: `
<path d="M330 200 a90 90 0 1 0 90 120 a72 72 0 1 1 -90 -120z" fill="#fde68a"/>
${block(780, 210, 18, '#fde68a')}${block(860, 300, 14, '#fde68a')}${block(230, 450, 14, '#fde68a')}${block(900, 440, 18, '#fde68a')}${block(680, 170, 12, '#fde68a')}`,
    front: `
<path d="M424 322 L404 220 L500 322Z" fill="#8b5e3c" ${OUTLINE}/>
<path d="M721 322 L741 220 L645 322Z" fill="#8b5e3c" ${OUTLINE}/>`
  },
  'early-bird': {
    background: '#fff1d1',
    behind: `
<circle cx="572" cy="940" r="300" fill="#fdba74"/>
<path d="M200 700 l-60 -30 M240 560 l-70 -10 M944 700 l60 -30 M904 560 l70 -10" stroke="#fb923c" stroke-width="16" stroke-linecap="round"/>`,
    front: `
<rect x="830" y="330" width="96" height="104" rx="12" fill="#fff" ${OUTLINE}/>
<path d="M926 360 q44 0 44 32 t-44 32" fill="none" ${OUTLINE}/>
<path d="M860 300 q-14 -30 0 -60 M898 300 q-14 -30 0 -60" fill="none" stroke="#9ca3af" stroke-width="10" stroke-linecap="round"/>
${block(721, 371, 96, '#62B9ED')}
<ellipse cx="640" cy="290" rx="48" ry="38" fill="#facc15" ${OUTLINE}/>
<circle cx="656" cy="280" r="7" fill="${INK}"/>
<path d="M686 288 l26 8 l-26 8z" fill="#f97316" ${THIN}/>`
  },
  juggler: {
    background: '#fde4f0',
    behind: `<path d="M330 330 Q572 40 814 330" fill="none" stroke="#f9a8d4" stroke-width="12" stroke-dasharray="20 22" stroke-linecap="round"/>`,
    front: `
${block(300, 290, 70, '#ef4444', 15)}${block(537, 120, 70, '#facc15', -10)}${block(774, 290, 70, '#22c55e', 25)}
<rect x="410" y="190" width="70" height="48" rx="6" fill="#fff" ${THIN} transform="rotate(-20 445 214)"/>
<path d="M664 190 h70 a14 14 0 0 1 14 14 v30 a14 14 0 0 1 -14 14 h-40 l-20 20 v-20 h-10 a14 14 0 0 1 -14 -14 v-30 a14 14 0 0 1 14 -14z" fill="#60a5fa" ${THIN}/>`
  },
  novelist: {
    background: '#fbeed8',
    hideFeet: true,
    front: `
<path d="M572 760 C480 720 360 720 280 750 V900 C360 870 480 870 572 910Z" fill="#fff" ${OUTLINE}/>
<path d="M572 760 C664 720 784 720 864 750 V900 C784 870 664 870 572 910Z" fill="#fff" ${OUTLINE}/>
<path d="M330 790 q80 -20 190 0 M330 830 q80 -20 190 0 M624 790 q80 -20 190 0 M624 830 q80 -20 190 0" fill="none" stroke="#d6c3a1" stroke-width="9" stroke-linecap="round"/>
<rect x="230" y="300" width="80" height="100" rx="6" fill="#fff" ${THIN} transform="rotate(-18 270 350)"/>
<rect x="840" y="250" width="70" height="90" rx="6" fill="#fff" ${THIN} transform="rotate(16 875 295)"/>
<path d="M248 330 h44 M248 352 h44 M858 280 h34 M858 300 h34" stroke="#d6c3a1" stroke-width="7" transform="rotate(0)"/>`
  },
  'mouse-marathoner': {
    background: '#fdf3cf',
    behind: `<path d="M180 420 h80 M170 480 h110 M190 540 h70" stroke="#facc15" stroke-width="16" stroke-linecap="round"/>`,
    front: `
<rect x="424" y="350" width="297" height="34" fill="#ef4444" ${THIN}/>
<path d="M721 367 l50 -30 l-10 40 l40 10" fill="none" stroke="#ef4444" stroke-width="16" stroke-linecap="round" stroke-linejoin="round"/>
<path d="M530 616 L572 700 L614 616" fill="none" stroke="#2563eb" stroke-width="26"/>
<circle cx="572" cy="730" r="54" fill="#fbbf24" ${OUTLINE}/>
<path d="M572 700 l9 20 21 3 -15 15 4 21 -19 -10 -19 10 4 -21 -15 -15 21 -3z" fill="#fde68a"/>`
  },
  'eiffel-climber': {
    background: '#e4eaf2',
    behind: `
<g transform="translate(-10 20)"><path d="M180 900 L255 560 H240 L282 280 L290 210 L298 280 L340 560 H325 L400 900 H350 Q290 760 230 900Z" fill="#94a3b8" ${OUTLINE}/>
<path d="M248 560 h84 M270 400 h40" ${THIN}/>
<path d="M290 210 V140" ${THIN}/>
<path d="M290 140 h60 l-16 18 l16 18 h-60" fill="#ef4444" ${THIN}/></g>`,
    front: `${block(860, 300, 22, '#64748b')}${block(900, 380, 16, '#94a3b8')}`
  },
  'keyboard-pianist': {
    background: '#e6e8ee',
    hideFeet: true,
    front: `
<rect x="250" y="720" width="644" height="170" rx="16" fill="#fff" ${OUTLINE}/>
<path d="M342 720 V890 M434 720 V890 M526 720 V890 M618 720 V890 M710 720 V890 M802 720 V890" ${THIN}/>
${[322, 414, 598, 690, 782].map((x) => `<rect x="${x}" y="720" width="40" height="100" fill="${INK}"/>`).join('')}
${note(270, 330, '#334155')}${note(850, 260, '#334155')}${note(380, 220, '#6366f1')}`
  },
  'click-collector': {
    background: '#d5f1f7',
    front: `
<path d="M300 760 C220 760 210 660 290 640" fill="none" stroke="${INK}" stroke-width="10" stroke-linecap="round"/>
<rect x="240" y="740" width="130" height="180" rx="65" fill="#fff" ${OUTLINE} transform="rotate(-12 305 830)"/>
<path d="M290 744 l14 62 M250 812 l118 -26" ${THIN} transform="rotate(0)"/>
<path d="M200 720 l-34 -30 M262 690 l-6 -44 M330 700 l22 -38" stroke="#0891b2" stroke-width="14" stroke-linecap="round"/>
<path d="M880 300 l0 -60 M920 330 l44 -40 M930 390 l60 -6" stroke="#0891b2" stroke-width="14" stroke-linecap="round"/>
<rect x="800" y="330" width="96" height="140" rx="48" fill="#fff" ${OUTLINE}/>
<path d="M848 330 V390 M800 390 H896" ${THIN}/>
<path d="M848 342 v36" stroke="#0891b2" stroke-width="14" stroke-linecap="round"/>`
  },
  'reflective-sage': {
    background: '#d8f3e7',
    eyes: 'closed',
    hideFeet: true,
    behind: `<circle cx="572" cy="460" r="330" fill="none" stroke="#a7e3c6" stroke-width="18"/>`,
    front: `
<path d="M470 768 L330 836" stroke="#424C66" stroke-width="58" stroke-linecap="round"/>
<path d="M674 768 L814 836" stroke="#424C66" stroke-width="58" stroke-linecap="round"/>
<path d="M342 846 L690 884" stroke="#424C66" stroke-width="50" stroke-linecap="round"/>
<path d="M802 846 L454 884" stroke="#5b6684" stroke-width="50" stroke-linecap="round"/>
<path d="M250 330 q40 -60 100 -40 q-40 60 -100 40z" fill="#34d399" ${THIN}/>
<path d="M860 270 q40 -60 100 -40 q-40 60 -100 40z" fill="#34d399" ${THIN}/>
<path d="M880 520 q30 -50 80 -30 q-30 50 -80 30z" fill="#6ee7b7" ${THIN}/>`
  },
  'data-detective': {
    background: '#dbe6fd',
    front: `
<path d="M840 420 L790 470" stroke="${INK}" stroke-width="40" stroke-linecap="round"/>
<path d="M840 420 L790 470" stroke="#7c4a24" stroke-width="22" stroke-linecap="round"/>
<circle cx="880" cy="330" r="86" fill="#e0f2fe" fill-opacity=".6" stroke="${INK}" stroke-width="22"/>
${block(850, 300, 60, '#4F98F8')}
<path d="M840 270 q20 -14 40 -10" stroke="#fff" stroke-width="12" stroke-linecap="round"/>
<path d="M440 330 Q440 210 572 210 Q704 210 704 330Z" fill="#a16207" ${OUTLINE}/>
<path d="M470 300 L680 240 M470 250 L640 210 M520 330 L700 280" stroke="#854d0e" stroke-width="10"/>
<path d="M400 330 H744 Q744 360 572 360 Q400 360 400 330Z" fill="#854d0e" ${OUTLINE}/>`
  },
  'variety-pack': {
    background: '#fde2e7',
    hideFeet: true,
    front: `
<rect x="290" y="690" width="564" height="210" rx="26" fill="#9f1239" ${OUTLINE}/>
<rect x="315" y="712" width="250" height="78" rx="12" fill="#fef3c7"/>
<rect x="580" y="712" width="250" height="78" rx="12" fill="#dcfce7"/>
<rect x="315" y="805" width="160" height="74" rx="12" fill="#e0f2fe"/>
<rect x="490" y="805" width="340" height="74" rx="12" fill="#fce7f3"/>
<circle cx="360" cy="750" r="20" fill="#f97316"/><circle cx="410" cy="750" r="20" fill="#f97316"/>
${block(620, 732, 38, '#22c55e')}${block(680, 732, 38, '#16a34a')}
<path d="M340 840 h110" stroke="#0284c7" stroke-width="14" stroke-linecap="round"/>
${heart(560, 845, 40, '#ec4899')}${sparkle(660, 842, 28, '#a855f7')}`
  },
  'one-track-mind': {
    background: '#fde2e2',
    hideFeet: true,
    behind: `<circle cx="300" cy="280" r="50" fill="#fff"/><circle cx="240" cy="220" r="36" fill="#fff"/><circle cx="200" cy="160" r="24" fill="#fff"/>`,
    front: `
<path d="M436 330 Q436 230 572 230 Q708 230 708 330Z" fill="#1d4ed8" ${OUTLINE}/>
<path d="M470 245 V330 M520 234 V330 M572 230 V330 M624 234 V330 M674 245 V330" stroke="#fff" stroke-width="12"/>
<path d="M410 330 H790 Q790 352 572 352 Q410 352 410 330Z" fill="#1e3a8a" ${OUTLINE}/>
<rect x="150" y="800" width="844" height="160" fill="#a8a29e"/>
${[200, 300, 400, 500, 600, 700, 800, 900].map((x) => `<rect x="${x}" y="800" width="40" height="120" fill="#78350f"/>`).join('')}
<path d="M150 830 H994 M150 890 H994" stroke="#475569" stroke-width="18"/>`
  },
  'siesta-fan': {
    background: '#d5f5f1',
    eyes: 'closed',
    hideFeet: true,
    behind: `<path d="M180 640 L200 340 M964 640 L944 340" stroke="#92400e" stroke-width="22" stroke-linecap="round"/>`,
    front: `
<path d="M200 640 Q572 980 944 640 Q572 860 200 640Z" fill="#f59e0b" ${OUTLINE}/>
<path d="M260 700 Q572 900 884 700" fill="none" stroke="#fde68a" stroke-width="14"/>
<text x="760" y="300" font-family="Arial, sans-serif" font-weight="800" font-size="90" fill="#0d9488">Z</text>
<text x="850" y="220" font-family="Arial, sans-serif" font-weight="800" font-size="64" fill="#0d9488">z</text>
<text x="910" y="160" font-family="Arial, sans-serif" font-weight="800" font-size="44" fill="#0d9488">z</text>`
  },
  clockwork: {
    background: '#f6e9d8',
    behind: `
<circle cx="290" cy="300" r="120" fill="#fff" ${OUTLINE}/>
<path d="M290 300 V215 M290 300 L345 330" ${OUTLINE}/>
<circle cx="290" cy="300" r="12" fill="${INK}"/>
<g transform="translate(860 270)">
${[0, 45, 90, 135].map((angle) => `<rect x="-14" y="-92" width="28" height="184" fill="#b45309" transform="rotate(${angle})"/>`).join('')}
<circle r="72" fill="#d97706" ${OUTLINE}/><circle r="26" fill="#f6e9d8" ${OUTLINE}/>
</g>`
  },
  sprinter: {
    background: '#feeadb',
    behind: `<path d="M150 420 h120 M170 500 h90 M150 580 h110" stroke="#fb923c" stroke-width="18" stroke-linecap="round"/>
${block(230, 820, 30, '#d6b48a')}${block(290, 860, 22, '#d6b48a')}${block(190, 760, 18, '#d6b48a')}`,
    front: `
<rect x="424" y="350" width="297" height="34" fill="#f97316" ${THIN}/>
<path d="M424 367 l-60 -20 l10 40 l-50 10" fill="none" stroke="#f97316" stroke-width="16" stroke-linecap="round" stroke-linejoin="round"/>`
  },
  'beach-mode': {
    background: '#fff0c7',
    eyes: 'none',
    hideFeet: true,
    behind: `
<path d="M330 930 L360 300" stroke="#92400e" stroke-width="18" stroke-linecap="round"/>
<path d="M120 330 Q360 60 600 330Z" fill="#ef4444" ${OUTLINE}/>
<path d="M240 330 Q300 130 360 110 Q420 130 480 330Z" fill="#fff"/>
<path d="M120 330 Q360 60 600 330Z" fill="none" ${OUTLINE}/>`,
    front: `
${SUNGLASSES}
<path d="M130 820 q120 -60 260 -20 t260 0 t260 -10 t200 10 V960 H130Z" fill="#f5d491" ${OUTLINE}/>
<rect x="700" y="790" width="150" height="20" rx="6" fill="#94a3b8" ${THIN} transform="rotate(-8 775 800)"/>
${block(260, 860, 14, '#e0b96a')}${block(560, 880, 12, '#e0b96a')}`
  },
  'back-from-the-beach': {
    background: '#dbf1fc',
    front: `
<path d="M424 376 H721 V430 H424Z" fill="#fb8a8a"/>
<ellipse cx="486" cy="628" rx="32" ry="17" fill="#f87171"/>
<ellipse cx="758" cy="628" rx="32" ry="17" fill="#f87171"/>
<path d="M600 410 l14 -10 M640 416 l14 -10" stroke="#fff" stroke-width="6" stroke-linecap="round"/>
<path d="M470 300 h100v40q0 34 -50 34t-50 -34z" fill="${INK}" transform="rotate(-8 520 320)"/>
<path d="M600 296 h100v40q0 34 -50 34t-50 -34z" fill="${INK}" transform="rotate(-8 650 320)"/>
<path d="M568 312 h34" ${OUTLINE}/>
<path d="M230 860 q40 -110 120 0 z" fill="#fbcfe8" ${OUTLINE}/>
<path d="M290 860 l0 -70 M260 860 l15 -60 M320 860 l-15 -60" ${THIN}/>
${block(820, 860, 18, '#f5d491')}${block(870, 820, 14, '#f5d491')}${block(760, 890, 12, '#f5d491')}
${block(300, 300, 34, '#74DAE2')}${block(860, 300, 24, '#0ea5e9')}`
  },
  'steady-metronome': {
    background: '#e5e4fb',
    front: `
<path d="M840 260 L900 260 L960 720 L780 720Z" fill="#a16207" ${OUTLINE}/>
<path d="M870 650 L920 320" stroke="${INK}" stroke-width="10" stroke-linecap="round"/>
<rect x="895" y="380" width="40" height="30" fill="#fde68a" ${THIN} transform="rotate(9 915 395)"/>
${note(260, 340, '#4f46e5')}${note(360, 230, '#818cf8')}${note(230, 500, '#6366f1')}`
  }
};

/** The badge illustration as a standalone SVG document. */
export function renderBadgeSvg(id: WeeklyBadgeId): string {
  const art = ART[id];
  const eyes = art.eyes === 'closed' ? EYES_CLOSED : art.eyes === 'none' ? '' : EYES_OPEN;
  return (
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${VIEW_BOX}" role="presentation">` +
    `<circle cx="${CENTER.x}" cy="${CENTER.y}" r="${CENTER.r}" fill="${art.background}"/>` +
    (art.behind ?? '') +
    BODY +
    (art.hideFeet ? '' : FEET) +
    eyes +
    (art.front ?? '') +
    '</svg>'
  );
}

export function hasBadgeArt(id: string): id is WeeklyBadgeId {
  return Object.prototype.hasOwnProperty.call(ART, id);
}
