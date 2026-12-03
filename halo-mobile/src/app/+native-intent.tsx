export function redirectSystemPath({ path }: { path: string; initial: boolean }) {
  // AuthSession consumes the original URL. The router never receives the code as a screen parameter.
  return /^halo:\/\/auth\/callback(?:[?#]|$)/.test(path) ? '/welcome' : path;
}
