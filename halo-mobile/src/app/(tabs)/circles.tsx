import { useSession } from '../../session';
import MyShift from '../../screens/MyShift';
import Circles from '../../screens/Circles';
import Teams from '../../screens/Teams';
import { useWorkMode } from '../../work-mode';

export default function Directory() {
  const { mode } = useWorkMode();
  if (useSession().employee) return <MyShift />;
  return mode === 'work' ? <Teams /> : <Circles />;
}
