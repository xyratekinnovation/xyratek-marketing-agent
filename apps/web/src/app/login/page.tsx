import Link from "next/link";
import { Logo } from "@/components/ui";

export default function Login() {
  return (
    <div className="grid min-h-screen lg:grid-cols-[1fr_520px]">
      <div className="relative hidden overflow-hidden bg-teal-900 p-12 text-white lg:flex lg:flex-col">
        <div className="flex items-center gap-2.5">
          <Logo className="h-8 w-8" />
          <span className="text-[17px] font-bold">Xyratek Growth Engine</span>
        </div>
        {/* isometric grid: the 3D viewport Xyratek sells into */}
        <svg
          className="absolute inset-0 h-full w-full opacity-[0.16] [mask-image:linear-gradient(to_left,black,transparent_85%)]"
          aria-hidden
        >
          <defs>
            <pattern id="iso" width="48" height="83.14" patternUnits="userSpaceOnUse">
              <path d="M0 0L48 83.14M48 0L0 83.14M0 41.57H48" stroke="#cfe8e6" strokeWidth="0.8" fill="none" />
            </pattern>
          </defs>
          <rect width="100%" height="100%" fill="url(#iso)" />
        </svg>
        <div className="relative mt-auto max-w-md">
          <p className="text-[30px] font-bold leading-tight tracking-[-0.02em]">
            Find the D2C brands that need 3D and automation, and reach them well.
          </p>
          <p className="mt-4 text-[15px] text-teal-100/75">
            India, UAE and the United Kingdom. Every message reviewed by a person.
          </p>
        </div>
      </div>

      <div className="flex items-center justify-center bg-panel px-6">
        <div className="w-full max-w-sm">
          <div className="mb-8 flex items-center gap-2.5 lg:hidden">
            <Logo className="h-8 w-8" />
            <span className="text-[17px] font-bold">Xyratek Growth Engine</span>
          </div>
          <h1 className="text-[24px] font-bold tracking-[-0.01em]">Sign in</h1>
          <p className="mt-1 text-[14px] text-muted">Use your Xyratek Google Workspace account.</p>
          <Link
            href="/"
            className="mt-6 flex h-11 w-full items-center justify-center gap-2 rounded-lg border border-line-strong text-[14.5px] font-semibold hover:bg-canvas"
          >
            Continue with Google
          </Link>
          <p className="mt-4 text-[13px] text-faint">
            You will be asked for your two-factor code. Access is limited to people invited by an admin.
          </p>
        </div>
      </div>
    </div>
  );
}
