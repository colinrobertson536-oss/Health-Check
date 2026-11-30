"use client";

import { useEffect, useRef } from "react";

type Point3D = readonly [x: number, y: number, z: number];

const RINGS = 16;
const MERIDIANS = 28;
const CIRCLE = Math.PI * 2;

function heartPoint(longitude: number, latitude: number): Point3D {
  const radius = Math.sin(latitude);
  const outlineY =
    13 * Math.cos(longitude) -
    5 * Math.cos(2 * longitude) -
    2 * Math.cos(3 * longitude) -
    Math.cos(4 * longitude);

  return [
    Math.pow(Math.sin(longitude), 3) * radius,
    ((outlineY + 2.5) / 16) * radius,
    Math.cos(latitude) * 0.62,
  ];
}

const mesh: Point3D[][] = [
  ...Array.from({ length: RINGS }, (_, ring) =>
    Array.from({ length: 73 }, (_, step) =>
      heartPoint((step / 72) * CIRCLE, ((ring + 1) / (RINGS + 1)) * Math.PI),
    ),
  ),
  ...Array.from({ length: MERIDIANS }, (_, meridian) =>
    Array.from({ length: 37 }, (_, step) =>
      heartPoint((meridian / MERIDIANS) * CIRCLE, (step / 36) * Math.PI),
    ),
  ),
];

function drawHeart(
  context: CanvasRenderingContext2D,
  width: number,
  height: number,
  elapsed: number,
  beatInterval: number | null,
) {
  context.clearRect(0, 0, width, height);

  const phase = beatInterval ? (elapsed % beatInterval) / beatInterval : 0;
  const beat = beatInterval
    ? Math.exp(-Math.pow((phase - 0.15) / 0.065, 2)) +
      0.34 * Math.exp(-Math.pow((phase - 0.31) / 0.09, 2))
    : 0;
  const scale = Math.min(width * 0.34, height * 0.37) * (1 + beat * 0.085);
  const yaw = 0.23 + 0.19 * Math.sin(elapsed / 2100);
  const pitch = 0.12;
  const cosYaw = Math.cos(yaw);
  const sinYaw = Math.sin(yaw);
  const cosPitch = Math.cos(pitch);
  const sinPitch = Math.sin(pitch);

  function project([x, y, z]: Point3D): Point3D {
    const turnedX = x * cosYaw + z * sinYaw;
    const turnedZ = z * cosYaw - x * sinYaw;
    const turnedY = y * cosPitch - turnedZ * sinPitch;
    const depth = y * sinPitch + turnedZ * cosPitch;
    const perspective = 4 / (4 - depth);
    return [width / 2 + turnedX * scale * perspective, height / 2 - turnedY * scale * perspective, depth];
  }

  const back = new Path2D();
  const front = new Path2D();
  for (const line of mesh) {
    let previous = project(line[0]);
    for (let index = 1; index < line.length; index++) {
      const next = project(line[index]);
      const path = previous[2] + next[2] < 0 ? back : front;
      path.moveTo(previous[0], previous[1]);
      path.lineTo(next[0], next[1]);
      previous = next;
    }
  }

  context.lineWidth = 0.8;
  context.strokeStyle = "rgba(79, 141, 181, 0.25)";
  context.stroke(back);
  context.lineWidth = 1;
  context.strokeStyle = "rgba(142, 225, 255, 0.87)";
  context.stroke(front);
}

export function PulseMesh({ rate, animated }: { rate: number | null; animated: boolean }) {
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    const context = canvas?.getContext("2d");
    if (!canvas || !context) return;

    const interval = animated && rate && rate > 0 ? 60_000 / rate : null;
    const start = performance.now();
    let width = 0;
    let height = 0;
    let frame = 0;
    let lastDraw = 0;

    const resize = () => {
      width = canvas.clientWidth;
      height = canvas.clientHeight;
      const pixelRatio = Math.min(window.devicePixelRatio, 2);
      canvas.width = Math.round(width * pixelRatio);
      canvas.height = Math.round(height * pixelRatio);
      context.setTransform(pixelRatio, 0, 0, pixelRatio, 0, 0);
      drawHeart(context, width, height, interval ? performance.now() - start : 0, interval);
    };

    const paint = (now: number) => {
      if (now - lastDraw >= 32) {
        drawHeart(context, width, height, now - start, interval);
        lastDraw = now;
      }
      frame = requestAnimationFrame(paint);
    };

    resize();
    const observer = new ResizeObserver(resize);
    observer.observe(canvas);
    if (interval) frame = requestAnimationFrame(paint);

    return () => {
      observer.disconnect();
      cancelAnimationFrame(frame);
    };
  }, [animated, rate]);

  return (
    <canvas
      ref={canvasRef}
      aria-hidden="true"
      className="relative block h-[224px] w-full drop-shadow-[0_0_14px_rgba(91,194,255,0.38)] sm:h-[282px]"
    />
  );
}
