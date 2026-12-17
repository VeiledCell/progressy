import { COLOR_PALETTE } from '../data/presets';
import { RunRecord, Schedule } from '../types';
import { formatHumanDuration, formatShortDate, getScheduleTotalSeconds } from './format';

export function buildProgressShareText(
  senderName: string,
  schedule: Schedule,
  run?: RunRecord
): string {
  const who = senderName.trim() || 'I';
  if (run) {
    const pct = Math.round((run.completedBlocks / Math.max(1, run.totalBlocks)) * 100);
    return [
      `⏱️ progressy Session Complete — ${schedule.name}`,
      `👤 ${who} finished ${run.completedBlocks}/${run.totalBlocks} blocks (${pct}%)`,
      `🕒 Structured Time: ${formatHumanDuration(run.actualActiveSec)}`,
      `🎯 Focus Adherence: ${run.adherenceScore}/100 | Pauses: ${run.totalPauses}`,
      `Try my schedule in progressy!`,
    ].join('\n');
  }
  const total = formatHumanDuration(getScheduleTotalSeconds(schedule.blocks));
  const blockList = schedule.blocks
    .map((b, i) => `  ${i + 1}. ${b.label} (${formatHumanDuration(b.durationSec)})`)
    .join('\n');
  return [
    `⏱️ progressy Time Structure — ${schedule.name} (${total})`,
    blockList,
    `Shared by ${who} via progressy`,
  ].join('\n');
}

function drawRoundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

export function renderShareCardDataUrl(
  senderName: string,
  schedule: Schedule,
  run?: RunRecord
): string {
  const width = 1080;
  const height = 640;
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) return '';

  // Background gradient
  const bg = ctx.createLinearGradient(0, 0, width, height);
  bg.addColorStop(0, '#0b1120');
  bg.addColorStop(0.55, '#111c33');
  bg.addColorStop(1, '#0f172a');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, width, height);

  // Subtle glow accents
  const glow1 = ctx.createRadialGradient(180, 120, 20, 180, 120, 360);
  glow1.addColorStop(0, 'rgba(99, 102, 241, 0.25)');
  glow1.addColorStop(1, 'rgba(99, 102, 241, 0)');
  ctx.fillStyle = glow1;
  ctx.fillRect(0, 0, width, height);

  const glow2 = ctx.createRadialGradient(920, 520, 20, 920, 520, 340);
  glow2.addColorStop(0, 'rgba(6, 182, 212, 0.2)');
  glow2.addColorStop(1, 'rgba(6, 182, 212, 0)');
  ctx.fillStyle = glow2;
  ctx.fillRect(0, 0, width, height);

  // Outer card frame
  drawRoundedRect(ctx, 44, 44, width - 88, height - 88, 28);
  ctx.fillStyle = 'rgba(15, 23, 42, 0.72)';
  ctx.fill();
  ctx.lineWidth = 2;
  ctx.strokeStyle = 'rgba(148, 163, 184, 0.22)';
  ctx.stroke();

  // Brand badge
  ctx.fillStyle = '#38bdf8';
  ctx.font = '700 22px Inter, system-ui, sans-serif';
  ctx.fillText('PROGRESSY  •  TIME STRUCTURER', 88, 108);

  // Date / Sender pill on right
  const rightMeta = run
    ? `${senderName || 'progressy User'} • ${formatShortDate(run.endedAt)}`
    : `Shared by ${senderName || 'progressy User'}`;
  ctx.fillStyle = '#94a3b8';
  ctx.font = '500 20px Inter, system-ui, sans-serif';
  const metaWidth = ctx.measureText(rightMeta).width;
  ctx.fillText(rightMeta, width - 88 - metaWidth, 108);

  // Schedule Title
  ctx.fillStyle = '#f8fafc';
  ctx.font = '800 46px Inter, system-ui, sans-serif';
  const titleText =
    schedule.name.length > 32 ? `${schedule.name.slice(0, 31)}…` : schedule.name;
  ctx.fillText(titleText, 88, 178);

  // Subtitle
  ctx.fillStyle = '#cbd5e1';
  ctx.font = '500 22px Inter, system-ui, sans-serif';
  const subtitle = run
    ? `Completed ${run.completedBlocks} of ${run.totalBlocks} scheduled timer blocks`
    : `${schedule.blocks.length} sequenced timer blocks • ${formatHumanDuration(
        getScheduleTotalSeconds(schedule.blocks)
      )} total`;
  ctx.fillText(subtitle, 88, 222);

  // Metrics row (3 cards)
  const metrics = run
    ? [
        { label: 'STRUCTURED TIME', value: formatHumanDuration(run.actualActiveSec), accent: '#38bdf8' },
        { label: 'ADHERENCE SCORE', value: `${run.adherenceScore}%`, accent: '#34d399' },
        {
          label: 'PAUSES / RESTARTS',
          value: `${run.totalPauses} / ${run.totalRestarts}`,
          accent: '#a78bfa',
        },
      ]
    : [
        {
          label: 'TOTAL DURATION',
          value: formatHumanDuration(getScheduleTotalSeconds(schedule.blocks)),
          accent: '#38bdf8',
        },
        { label: 'TIMER BLOCKS', value: `${schedule.blocks.length}`, accent: '#34d399' },
        {
          label: 'VOICE & CHIME',
          value: 'Auto-Advance',
          accent: '#a78bfa',
        },
      ];

  const cardW = 286;
  const cardGap = 23;
  metrics.forEach((m, i) => {
    const cx = 88 + i * (cardW + cardGap);
    const cy = 264;
    drawRoundedRect(ctx, cx, cy, cardW, 130, 18);
    ctx.fillStyle = 'rgba(30, 41, 59, 0.8)';
    ctx.fill();
    ctx.strokeStyle = 'rgba(148, 163, 184, 0.16)';
    ctx.lineWidth = 1.5;
    ctx.stroke();

    ctx.fillStyle = '#94a3b8';
    ctx.font = '700 15px Inter, system-ui, sans-serif';
    ctx.fillText(m.label, cx + 24, cy + 40);

    ctx.fillStyle = m.accent;
    ctx.font = '800 40px "JetBrains Mono", monospace';
    ctx.fillText(m.value, cx + 24, cy + 96);
  });

  // Timeline bar section
  ctx.fillStyle = '#94a3b8';
  ctx.font = '700 15px Inter, system-ui, sans-serif';
  ctx.fillText('SCHEDULE SEQUENCE', 88, 444);

  const barX = 88;
  const barY = 462;
  const barW = width - 176;
  const barH = 32;
  const totalSec = Math.max(1, getScheduleTotalSeconds(schedule.blocks));

  let curX = barX;
  schedule.blocks.forEach((block, i) => {
    const segW = Math.max(14, (block.durationSec / totalSec) * barW - (i < schedule.blocks.length - 1 ? 6 : 0));
    const palette = COLOR_PALETTE[block.color] || COLOR_PALETTE.indigo;
    drawRoundedRect(ctx, curX, barY, Math.min(segW, barX + barW - curX), barH, 8);
    ctx.fillStyle = palette.hex;
    ctx.fill();
    curX += segW + 6;
  });

  // Legend chips (first 5 blocks)
  let chipX = 88;
  const chipY = 534;
  schedule.blocks.slice(0, 5).forEach((block) => {
    const palette = COLOR_PALETTE[block.color] || COLOR_PALETTE.indigo;
    const text = `${block.label.slice(0, 16)} (${formatHumanDuration(block.durationSec)})`;
    ctx.font = '600 15px Inter, system-ui, sans-serif';
    const textW = ctx.measureText(text).width;
    if (chipX + textW + 34 > width - 88) return;

    ctx.beginPath();
    ctx.arc(chipX + 7, chipY - 5, 6, 0, Math.PI * 2);
    ctx.fillStyle = palette.hex;
    ctx.fill();

    ctx.fillStyle = '#cbd5e1';
    ctx.fillText(text, chipX + 20, chipY);
    chipX += textW + 40;
  });

  return canvas.toDataURL('image/png');
}

export async function shareProgressWithFriends(opts: {
  senderName: string;
  schedule: Schedule;
  run?: RunRecord;
  shareUrl: string;
  cardDataUrl: string;
}): Promise<'shared' | 'copied'> {
  const text = `${buildProgressShareText(opts.senderName, opts.schedule, opts.run)}\n\n${opts.shareUrl}`;

  if (typeof navigator !== 'undefined' && navigator.share) {
    try {
      const shareData: ShareData = {
        title: `progressy — ${opts.schedule.name}`,
        text,
        url: opts.shareUrl,
      };
      // Attach PNG card if supported
      if (opts.cardDataUrl && navigator.canShare) {
        const res = await fetch(opts.cardDataUrl);
        const blob = await res.blob();
        const file = new File([blob], 'progressy-session.png', { type: 'image/png' });
        if (navigator.canShare({ files: [file] })) {
          shareData.files = [file];
        }
      }
      await navigator.share(shareData);
      return 'shared';
    } catch {
      // Fallback to clipboard if user canceled or share failed
    }
  }

  if (typeof navigator !== 'undefined' && navigator.clipboard) {
    await navigator.clipboard.writeText(text);
  }
  return 'copied';
}
