const dark = [33, 23, 16];
const light = [248, 243, 237];
const clamp = n => Math.max(0, Math.min(1, n));
const luminance = rgb => rgb.map(x => x / 255).map(x => x <= .04045 ? x / 12.92 : ((x + .055) / 1.055) ** 2.4).reduce((sum, x, i) => sum + x * [.2126, .7152, .0722][i], 0);
const ratio = (a, b) => (Math.max(a, b) + .05) / (Math.min(a, b) + .05);

export function sectionPalette(amount) {
  const t = clamp(amount);
  const bg = dark.map((x, i) => Math.round(x + (light[i] - x) * t));
  const l = luminance(bg);
  const cream = [255, 246, 235], ink = [33, 23, 16], wine = [112, 16, 20];
  const white = [255,255,255], black = [0,0,0];
  const darkText = ratio(l, luminance(ink)) >= 4.5;
  const text = darkText ? ink : ratio(l, luminance(cream)) >= 4.5 ? cream : ratio(l, 1) >= 4.5 ? white : black;
  const heading = ratio(l, luminance(wine)) >= 4.5 ? wine : text;
  return { bg, text, heading };
}

export function initScrollPalette(section) {
  const motion = window.matchMedia('(prefers-reduced-motion: reduce)');
  let frame = null;
  const update = () => {
    frame = null;
    // Finish the transition before the headline reaches the reading position.
    const top = section.getBoundingClientRect().top;
    const t = motion.matches ? 1 : clamp((window.innerHeight * .95 - top) / (window.innerHeight * .60));
    const {bg, text, heading} = sectionPalette(t);
    for (const [name, value] of Object.entries({bg,text,heading})) section.style.setProperty('--section-' + name, 'rgb(' + value.join(',') + ')');
  };
  const queue = () => { if (frame === null) frame = requestAnimationFrame(update); };
  update();
  window.addEventListener('scroll', queue, {passive:true});
  window.addEventListener('resize', queue);
  if (motion.addEventListener) motion.addEventListener('change', queue);
  else if (motion.addListener) motion.addListener(queue);
}

