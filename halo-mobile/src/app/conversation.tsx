import { router, useLocalSearchParams } from 'expo-router';

import { PersonalConversation } from '../components/PersonalConversation';

export default function ConversationScreen() {
  const { thread, title, subtitle, avatarName } = useLocalSearchParams<{
    thread: string; title: string; subtitle: string; avatarName?: string;
  }>();
  return (
    <PersonalConversation
      thread={thread}
      title={title || 'Conversation'}
      subtitle={subtitle || 'Halo conversation'}
      avatarName={avatarName}
      onBack={() => (router.canGoBack() ? router.back() : router.replace('/inbox'))}
    />
  );
}
