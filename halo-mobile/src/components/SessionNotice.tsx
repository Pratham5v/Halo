import { useSession } from '../session';
import { Loading, Notice, Status } from './ui';

export function SessionNotice() {
  const { api, data, error, refresh } = useSession();
  if (!api) {
    return <Status label="Connect a local account" detail="Add the seeded Halo accounts to the development configuration to use Daybook." icon="person-circle-outline" />;
  }
  if (error) return <Notice text={error} onRetry={() => void refresh()} />;
  if (!data) return <Loading />;
  return null;
}
