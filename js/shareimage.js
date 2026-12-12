/* ==================================================================
   shareimage.js — draw a workout recap as a PNG (1080×1350, the
   Instagram portrait size) on a <canvas>, then hand it to the phone's
   share sheet, or download it where sharing files isn't supported.

   ShareImage.render(data) → Promise<Blob>
     data = { title, subtitle, stats: [{label, value}],
              muscles: [{name, count, color}], prs: [{name, value}] }
   ShareImage.share(blob, filename, title) → Promise
================================================================== */
const ShareImage = (() => {
  const W = 1080, H = 1350;

  function cssVar(name, fallback) {
    const v = getComputedStyle(document.documentElement).getPropertyValue(name).trim();
    return v || fallback;
  }

  function roundRect(ctx, x, y, w, h, r) {
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.arcTo(x + w, y, x + w, y + h, r);
    ctx.arcTo(x + w, y + h, x, y + h, r);
    ctx.arcTo(x, y + h, x, y, r);
    ctx.arcTo(x, y, x + w, y, r);
    ctx.closePath();
  }

  // Shrink text until it fits maxWidth.
  function fitText(ctx, text, maxWidth, size, weight) {
    let s = size;
    do { ctx.font = `${weight} ${s}px -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif`; s -= 2; }
    while (ctx.measureText(text).width > maxWidth && s > 20);
  }

  function render(data) {
    const canvas = document.createElement('canvas');
    canvas.width = W; canvas.height = H;
    const ctx = canvas.getContext('2d');
    const bg = cssVar('--bg', '#0f1115');
    const surface = cssVar('--surface', '#171a21');
    const text = cssVar('--text', '#e7ebf0');
    const dim = cssVar('--text-dim', '#9aa4b2');
    const accent = cssVar('--accent', '#4f8cff');
    const good = cssVar('--good', '#35c98a');
    const font = (w, s) => `${w} ${s}px -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif`;

    // Background with a soft accent glow.
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, W, H);
    if (/^#[0-9a-f]{6}$/i.test(accent)) {
      const glow = ctx.createRadialGradient(W * 0.85, 0, 50, W * 0.85, 0, 900);
      glow.addColorStop(0, accent + '66');
      glow.addColorStop(1, accent + '00');
      ctx.fillStyle = glow;
      ctx.fillRect(0, 0, W, H);
    }

    const pad = 80;
    let y = 150;
    ctx.fillStyle = accent;
    ctx.font = font(700, 34);
    ctx.fillText('WORKOUT COMPLETE', pad, y);
    y += 95;
    ctx.fillStyle = text;
    fitText(ctx, data.title, W - pad * 2, 92, 800);
    ctx.fillText(data.title, pad, y);
    y += 60;
    ctx.fillStyle = dim;
    ctx.font = font(500, 36);
    ctx.fillText(data.subtitle, pad, y);
    y += 60;

    // Stat tiles, two per row.
    const gap = 24, tileW = (W - pad * 2 - gap) / 2, tileH = 170;
    data.stats.slice(0, 4).forEach((s, i) => {
      const x = pad + (i % 2) * (tileW + gap);
      const ty = y + Math.floor(i / 2) * (tileH + gap);
      ctx.fillStyle = surface;
      roundRect(ctx, x, ty, tileW, tileH, 28);
      ctx.fill();
      ctx.fillStyle = text;
      fitText(ctx, String(s.value), tileW - 60, 68, 800);
      ctx.fillText(String(s.value), x + 32, ty + 92);
      ctx.fillStyle = dim;
      ctx.font = font(500, 30);
      ctx.fillText(s.label, x + 32, ty + 140);
    });
    y += Math.ceil(Math.min(4, data.stats.length) / 2) * (tileH + gap) + 40;

    // Sets per muscle as bars.
    if (data.muscles.length) {
      ctx.fillStyle = dim;
      ctx.font = font(700, 30);
      ctx.fillText('SETS PER MUSCLE', pad, y);
      y += 30;
      const max = Math.max(...data.muscles.map(m => m.count));
      const labelW = 230, barMax = W - pad * 2 - labelW - 80;
      data.muscles.slice(0, 6).forEach(m => {
        y += 58;
        ctx.fillStyle = text;
        ctx.font = font(600, 34);
        ctx.fillText(m.name, pad, y);
        ctx.fillStyle = m.color;
        roundRect(ctx, pad + labelW, y - 30, Math.max(24, barMax * m.count / max), 34, 17);
        ctx.fill();
        ctx.fillStyle = dim;
        ctx.font = font(700, 32);
        ctx.fillText(String(m.count), pad + labelW + Math.max(24, barMax * m.count / max) + 18, y);
      });
      y += 50;
    }

    // Personal records.
    if (data.prs.length && y < H - 200) {
      y += 30;
      ctx.fillStyle = good;
      ctx.font = font(800, 36);
      ctx.fillText(`🏆 ${data.prs.length} new PR${data.prs.length > 1 ? 's' : ''}`, pad, y);
      ctx.font = font(500, 32);
      ctx.fillStyle = text;
      data.prs.slice(0, 3).forEach(p => {
        y += 50;
        if (y < H - 110) ctx.fillText(`${p.name} — ${p.value}`, pad, y);
      });
    }

    ctx.fillStyle = dim;
    ctx.font = font(600, 28);
    ctx.fillText('Workout Tracker', pad, H - 70);

    return new Promise(resolve => canvas.toBlob(resolve, 'image/png'));
  }

  async function share(blob, filename, title) {
    const file = new File([blob], filename, { type: 'image/png' });
    if (navigator.canShare && navigator.canShare({ files: [file] })) {
      try {
        await navigator.share({ files: [file], title });
        return 'shared';
      } catch (err) {
        if (err.name === 'AbortError') return 'cancelled';
        // fall through to download on other errors
      }
    }
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    return 'downloaded';
  }

  return { render, share };
})();
