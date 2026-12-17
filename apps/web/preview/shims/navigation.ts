import { usePath } from "./router";
export const usePathname = () => usePath();
export function notFound(): never {
  throw new Error("Not found");
}
export function useRouter() {
  return {
    push: (href: string) => (window.location.hash = href),
    replace: (href: string) => (window.location.hash = href),
    refresh: () => {},
  };
}
