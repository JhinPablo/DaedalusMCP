import { AbsoluteFill, staticFile, useCurrentFrame, useVideoConfig } from "remotion";
export const backgroundDuration = 960;
export type SceneTheme = "light" | "dark";
function Architecture() {
  const frame = useCurrentFrame(),
    { durationInFrames } = useVideoConfig();
  const phase = (frame / durationInFrames) * 2 * Math.PI;
  return (
    <g data-frame={frame}>
      <image
        href={staticFile("backgrounds/ascii-hand.svg")}
        x={-12 + Math.sin(phase) * 4}
        y={-8 + Math.cos(phase) * 2}
        width="1624"
        height="1016"
        preserveAspectRatio="xMidYMid slice"
      />
    </g>
  );
}
export function WorkshopScene({ theme }: { theme: SceneTheme }) {
  return (
    <AbsoluteFill style={{ background: "#000000" }}>
      <svg
        viewBox="0 0 1600 1000"
        width="100%"
        height="100%"
        preserveAspectRatio="xMidYMid slice"
        aria-hidden="true"
      >
        <Architecture />
        <rect
          x="0"
          y="0"
          width="1600"
          height="1000"
          fill={theme === "dark" ? "#000000" : "#f1f3f3"}
          opacity={theme === "dark" ? 0.1 : 0.6}
        />
      </svg>
    </AbsoluteFill>
  );
}
