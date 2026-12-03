const { readFileSync, writeFileSync } = require('node:fs');
const { dirname, join } = require('node:path');

const mountAnchor = '    const getStateFromURL = (0, react_1.useCallback)((url) => {';
const mountPatch = `    const linkingMounted = (0, react_1.useRef)(false);
    const initialLinkBeforeMount = (0, react_1.useRef)(undefined);
    (0, react_1.useEffect)(() => {
        linkingMounted.current = true;
        const pendingInitialLink = initialLinkBeforeMount.current;
        initialLinkBeforeMount.current = undefined;
        if (pendingInitialLink !== undefined && pendingInitialLink !== ref.current?.getCurrentRoute()?.path) {
            onUnhandledLinking(pendingInitialLink);
        }
        return () => {
            linkingMounted.current = false;
        };
    }, [onUnhandledLinking, ref]);
${mountAnchor}`;
const asyncAnchor = `                        if (typeof url === 'string') {
                            // If the link were handled, it gets cleared in NavigationContainer
                            onUnhandledLinking((0, extractPathFromURL_1.extractExpoPathFromURL)(prefixes, url));
                        }`;
const asyncPatch = `                        if (typeof url === 'string') {
                            // A cold-start URL can resolve before NavigationContainer commits.
                            const path = (0, extractPathFromURL_1.extractExpoPathFromURL)(prefixes, url);
                            if (linkingMounted.current) {
                                onUnhandledLinking(path);
                            }
                            else {
                                initialLinkBeforeMount.current = path;
                            }
                        }`;

function patchInitialLink() {
  // SDK 56 still has Expo's initial-link mount race.
  // https://github.com/expo/expo/issues/49378
  const packagePath = require.resolve('expo-router/package.json');
  const { version } = require(packagePath);
  if (version !== '56.2.22') {
    console.warn(`Skipping Halo's Expo Router 56.2.22 patch on ${version}.`);
    return;
  }

  const file = join(dirname(packagePath), 'build', 'fork', 'useLinking.native.js');
  const original = readFileSync(file, 'utf8');
  const source = original.replace(/\r\n/g, '\n');
  if (source.includes('const pendingInitialLink = initialLinkBeforeMount.current;')) return;
  if (!source.includes(mountAnchor) || !source.includes(asyncAnchor)) {
    throw new Error('Halo could not apply its Expo Router initial-link patch. Check the installed router source.');
  }

  const patched = source.replace(mountAnchor, mountPatch).replace(asyncAnchor, asyncPatch);
  writeFileSync(file, original.includes('\r\n') ? patched.replace(/\n/g, '\r\n') : patched);
}

patchInitialLink();
