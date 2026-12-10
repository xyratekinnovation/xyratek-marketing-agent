import { usePath } from "./router";
export const usePathname = () => usePath();
export function notFound(): never {
  throw new Error("Not found");
}
