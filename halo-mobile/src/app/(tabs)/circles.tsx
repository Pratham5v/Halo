import Circles from '../../screens/Circles';
import Teams from '../../screens/Teams';
import { useWorkMode } from '../../work-mode';

export default function Directory() {
  const { mode } = useWorkMode();
  return mode === 'work' ? <Teams /> : <Circles />;
}
