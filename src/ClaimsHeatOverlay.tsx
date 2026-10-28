import { useLayoutEffect, useRef } from 'react';
import type { HeatPoint } from './claims-heat';

function clamp(value: number, min: number, max: number) { return Math.max(min, Math.min(max, value)); }

function rgb(hex: string) {
  const value = Number.parseInt(hex.slice(1), 16);
  return [value >> 16 & 255, value >> 8 & 255, value & 255] as const;
}

// 优化后的热力光晕颜色：增强对比度，让高风险区域更加醒目
const stops = [
  [0, rgb('#4dabf7')],      // 浅蓝（增强可见度）
  [.35, rgb('#ffd43b')],    // 明黄
  [.65, rgb('#ff922b')],    // 橙色
  [.85, rgb('#ff6b6b')],    // 浅红
  [1, rgb('#e63946')],      // 深红（加强对比）
] as const;

function heatColor(value: number) {
  const score = clamp(value, 0, 1);
  const upper = stops.findIndex(([offset]) => offset >= score);
  if (upper <= 0) return stops[0][1];
  const [lowerOffset, lower] = stops[upper - 1];
  const [upperOffset, upperColor] = stops[upper];
  const ratio = (score - lowerOffset) / (upperOffset - lowerOffset);
  return lower.map((channel, index) => Math.round(channel + (upperColor[index] - channel) * ratio)) as [number, number, number];
}

export function ClaimsHeatOverlay({ points, visible }: { points: HeatPoint[]; visible: boolean }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  useLayoutEffect(() => {
    const element = canvas.current;
    if (!element) return;
    const rect = element.getBoundingClientRect();
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    element.width = Math.max(1, Math.round(rect.width * dpr));
    element.height = Math.max(1, Math.round(rect.height * dpr));
    const context = element.getContext('2d');
    if (!context) return;
    context.setTransform(dpr, 0, 0, dpr, 0, 0);
    context.clearRect(0, 0, rect.width, rect.height);
    if (!visible || !points.length) return;
    const radius = clamp(Math.min(rect.width, rect.height) * .04, 18, 42);
    [...points].sort((a, b) => a.weight - b.weight).forEach(point => {
      const pointRadius = radius * (.7 + point.weight * .65);
      const [red, green, blue] = heatColor(point.weight);
      const gradient = context.createRadialGradient(point.x, point.y, 0, point.x, point.y, pointRadius);
      gradient.addColorStop(0, `rgba(${red},${green},${blue},.64)`);
      gradient.addColorStop(.24, `rgba(${red},${green},${blue},.42)`);
      gradient.addColorStop(.68, `rgba(${red},${green},${blue},.12)`);
      gradient.addColorStop(1, `rgba(${red},${green},${blue},0)`);
      context.fillStyle = gradient;
      context.beginPath();
      context.arc(point.x, point.y, pointRadius, 0, Math.PI * 2);
      context.fill();
    });
  }, [points, visible]);
  return <canvas ref={canvas} className="claims-heat-overlay" aria-hidden="true" data-testid="claims-heat-overlay" data-visible={visible} />;
}
