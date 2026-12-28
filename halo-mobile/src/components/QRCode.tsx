import { useMemo } from 'react';
import { StyleSheet, View } from 'react-native';
import QRCodeLib from 'qrcode';
import Svg, { Path } from 'react-native-svg';

import { color } from './ui';

import { s } from '../layout';
export function QRCode({ value, size = 184 }: { value: string; size?: number }) {
  const { modules, path } = useMemo(() => {
    const qr = QRCodeLib.create(value, { errorCorrectionLevel: 'M' });
    const count = qr.modules.size;
    const data = qr.modules.data;
    const parts: string[] = [];
    for (let row = 0; row < count; row++) {
      for (let col = 0; col < count; col++) {
        if (data[row * count + col]) {
          parts.push(`M${col},${row}h1v1h-1z`);
        }
      }
    }
    return { modules: count, path: parts.join('') };
  }, [value]);

  return (
    <View style={styles.frame} accessible accessibilityLabel="Invitation QR code">
      <Svg width={size} height={size} viewBox={`0 0 ${modules} ${modules}`}>
        <Path d={path} fill={color.ink} />
      </Svg>
    </View>
  );
}

const styles = StyleSheet.create({
  frame: {
    padding: s(14),
    borderRadius: s(18),
    backgroundColor: color.white,
    borderWidth: 1,
    borderColor: color.line,
    alignSelf: 'center',
  },
});
