// Shared bottom-right toast for success / error / warning feedback.
const STYLES = {
  success: { background: "bg-green-500", icon: "✅" },
  error: { background: "bg-red-500", icon: "❌" },
  // Amber-600, not -500: white text on amber-500 is hard to read, and a warning
  // stays on screen long enough to be read.
  warning: { background: "bg-amber-600", icon: "⚠️" },
} as const;

export default function Toast({
  message,
  type,
}: {
  message: string;
  type: "success" | "error" | "warning";
}) {
  const { background, icon } = STYLES[type];
  return (
    <div
      className={`fixed bottom-6 right-6 z-[110] px-5 py-3 rounded-xl shadow-lg font-semibold text-white animate-slideUp flex items-center gap-2 ${background}`}
    >
      {icon} {message}
    </div>
  );
}
