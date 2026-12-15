import Daybook from '../../screens/Daybook';
import { WorkHome } from '../../screens/Work';
import { useWorkMode } from '../../work-mode';
export default function Home() {
  const { mode } = useWorkMode();
  return mode === 'work' ? <WorkHome /> : <Daybook />;
}
