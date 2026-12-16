import { useSession } from '../../session';
import Daybook from '../../screens/Daybook';
import { WorkHome } from '../../screens/Work';
import { useWorkMode } from '../../work-mode';
export default function Home() {
  const { mode } = useWorkMode();
  const {employee} = useSession();
  return mode === 'work' && !employee ? <WorkHome /> : <Daybook />;
}
