import { router, useLocalSearchParams } from 'expo-router';

import { WorkInbox } from '../screens/WorkInbox';

export default function WorkConversationScreen() {
  const { shiftId, threadId } = useLocalSearchParams<{ shiftId: string; threadId: string }>();
  return <WorkInbox initialShift={shiftId} initialThread={threadId} onClose={() => (router.canGoBack() ? router.back() : router.replace('/inbox'))} />;
}
