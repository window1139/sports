import "./globals.css";

export const metadata = {
  title: "핏루틴 FitRoutine",
  description: "위치/날씨/목표 기반 운동 루틴 추천",
};

export default function RootLayout({ children }) {
  return (
    <html lang="ko">
      <body>{children}</body>
    </html>
  );
}
