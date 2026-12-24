'use client';

import { useEffect, useRef } from 'react';

import styles from './LandingPage.module.css';

const RIBBON_CYCLE_MS = 8000;
const ribbons = [
  { curve: [0.28, 0.11, 0.07, 0.43], depth: 0.24, phase: 0, opacity: 0.7 },
  { curve: [0.46, 0.78, 0.22, 0.33], depth: 0.27, phase: 1.8, opacity: 0.9 },
  { curve: [0.78, 0.22, 0.48, 0.68], depth: 0.16, phase: 3.3, opacity: 0.55 },
  { curve: [0.71, 0.66, 0.51, 0.88], depth: 0.12, phase: 4.7, opacity: 0.65 },
] as const;

export function AcousticRibbons() {
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    const context = canvas?.getContext('2d');
    if (!canvas || !context) return;

    let width = 0;
    let height = 0;
    let fill: CanvasGradient | undefined;
    let frame = 0;
    let time = 0;
    let previousTime: number | undefined;
    let inView = false;
    const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');

    const draw = () => {
      if (!fill || !width || !height) return;
      context.clearRect(0, 0, width, height);
      const left = width * 0.3;
      const right = width * 0.68;
      const angle = ((time % RIBBON_CYCLE_MS) / RIBBON_CYCLE_MS) * 2 * Math.PI;
      for (const { curve, depth, phase, opacity } of ribbons) {
        const bend = Math.sin(angle + phase) * height * 0.16;
        const drift = Math.cos(angle + phase) * height * 0.115;
        const start = curve[0] * height + drift;
        const rise = curve[1] * height + bend;
        const fall = curve[2] * height - bend;
        const end = curve[3] * height - drift;
        const thickness = depth * height;

        context.globalAlpha = opacity;
        context.fillStyle = fill;
        context.beginPath();
        context.moveTo(0, start);
        context.bezierCurveTo(left, rise, right, fall, width, end);
        context.lineTo(width, end + thickness);
        context.bezierCurveTo(
          right,
          fall + thickness,
          left,
          rise + thickness,
          0,
          start + thickness,
        );
        context.closePath();
        context.fill();

        context.beginPath();
        context.moveTo(0, start);
        context.bezierCurveTo(left, rise, right, fall, width, end);
        context.stroke();
      }
    };

    const resize = () => {
      ({ width, height } = canvas.getBoundingClientRect());
      if (!width || !height) return;
      const scale = Math.min(window.devicePixelRatio || 1, 2);
      canvas.width = Math.round(width * scale);
      canvas.height = Math.round(height * scale);
      context.setTransform(scale, 0, 0, scale, 0, 0);
      context.strokeStyle = 'rgb(73 115 226 / 26%)';
      context.lineWidth = 1.2;
      fill = context.createLinearGradient(0, 0, 0, height);
      fill.addColorStop(0, 'rgb(109 148 238 / 5%)');
      fill.addColorStop(0.65, 'rgb(93 134 232 / 8%)');
      fill.addColorStop(1, 'rgb(93 134 232 / 0%)');
      draw();
    };

    const animate = (now: number) => {
      if (previousTime !== undefined) time += now - previousTime;
      previousTime = now;
      draw();
      frame = window.requestAnimationFrame(animate);
    };

    const syncMotion = () => {
      window.cancelAnimationFrame(frame);
      previousTime = undefined;
      if (inView && !document.hidden && !reducedMotion.matches) {
        frame = window.requestAnimationFrame(animate);
      }
    };

    resize();
    const sizeObserver = new ResizeObserver(resize);
    sizeObserver.observe(canvas);
    const viewportObserver = new IntersectionObserver(([entry]) => {
      inView = entry?.isIntersecting ?? false;
      syncMotion();
    });
    viewportObserver.observe(canvas);
    reducedMotion.addEventListener('change', syncMotion);
    document.addEventListener('visibilitychange', syncMotion);

    return () => {
      window.cancelAnimationFrame(frame);
      sizeObserver.disconnect();
      viewportObserver.disconnect();
      reducedMotion.removeEventListener('change', syncMotion);
      document.removeEventListener('visibilitychange', syncMotion);
    };
  }, []);

  return <canvas ref={canvasRef} className={styles.ribbons} aria-hidden="true" />;
}
