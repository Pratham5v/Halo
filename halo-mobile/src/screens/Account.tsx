import { router } from 'expo-router';
import { useState } from 'react';
import { useWorkMode } from '../work-mode';
import { StyleSheet, View } from 'react-native';

import { demoAccounts } from '../api';
import { SessionNotice } from '../components/SessionNotice';
import { Avatar, Button, color, Copy, Field, Icon, Notice, Page, Quiet, Row, Section, Strong, Title } from '../components/ui';
import { useAction, useSession } from '../session';

export default function Account() {
  const { account } = useSession();
  return <AccountContent key={account ?? 'local'} />;
}

function AccountContent() {
  const { mode } = useWorkMode();
  const { account, data, api, employee, switchPerspective, switchAccount, refresh, resetDemoSignIn, isDemo, signOutCognito } = useSession();
  const action = useAction();
  const switchAction = useAction();
  const [editing, setEditing] = useState(false);
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const me = data?.me;

  return (
    <Page>
      <Title>You.</Title>
      <SessionNotice />
      {me && api ? (
        <>
          <View style={styles.identity}><Avatar name={me.first_name} size={53} /><View style={{ flex: 1, gap: 3 }}>
            <Strong style={{ fontSize: 19 }}>{me.first_name || 'Your account'}</Strong>
            <Quiet>{me.email}</Quiet>
          </View></View>
          {editing ? (
            <View style={{ gap: 12 }}>
              <Field label="First name" value={name} onChangeText={setName} />
              <Field label="Phone number" value={phone} onChangeText={setPhone} keyboardType="phone-pad" placeholder="+91…" />
              <Quiet>You choose which circles can see this number. Sharing starts off.</Quiet>
              <Button label="Save profile" onPress={() => void action.run(async () => {
                await api.updateMe({ first_name: name.trim(), phone_number: phone.trim() });
                await refresh();
                setEditing(false);
              })} busy={action.busy} disabled={!name.trim()} />
              <Button label="Cancel" variant="link" onPress={() => { setEditing(false); action.clear(); }} />
              <Notice text={action.error} />
            </View>
          ) : <Button label="Edit profile" variant="secondary" onPress={() => {
            setName(me.first_name ?? '');
            setPhone(me.phone_number ?? '');
            setEditing(true);
          }} />}
        </>
      ) : null}
      {mode === 'work' && <Section title="Work perspective" panel>
        <Row title={employee?'Return to manager view':'Use employee view'}
          detail={isDemo ? (employee?'Switch back to Prathmesh':'Try a shift as Maya Rao') :
            (employee?'Open the manager dashboard':'Your shift, commute and manager')}
          leading={<Icon name={employee?'briefcase-outline':'route-outline'} tint={color.violet}/>}
          onPress={switchAction.busy ? undefined : ()=>void switchAction.run(async()=>{
            await switchPerspective();
            setEditing(false);
            if (employee && isDemo && data?.shift) {
              router.replace({pathname:'/inbox',params:{workShift:data.shift.id}});
            } else router.replace('/');
          })}/>
      </Section>}
      {isDemo && mode === 'work' ? <View style={styles.signOut}>
        <Notice text={switchAction.error} />
        <Button label="Sign out" variant="secondary" busy={switchAction.busy} onPress={() => void switchAction.run(resetDemoSignIn)} />
      </View> : isDemo ? (
        <Section title="Local demo accounts" panel>
          <Copy style={styles.accountIntro}>Switch roles to see the other side of a trip.</Copy>
          {demoAccounts.filter(person => !['Prathmesh','WorkMaya'].includes(person.name)).map(person => (
            <Row key={person.name} title={person.name} detail={person.name === account ? 'Current account' : undefined}
              leading={<Avatar name={person.name} />}
              trailing={person.name === account ? <Icon name="checkmark-circle" tint={color.violet} /> : undefined}
              onPress={!account || person.name === account || switchAction.busy
                ? undefined
                : () => void switchAction.run(() => switchAccount(person.name))} />
          ))}
          <Notice text={switchAction.error} />
          <Button label="Sign out" variant="link" disabled={switchAction.busy}
            onPress={() => void switchAction.run(resetDemoSignIn)} />
        </Section>
      ) : (
        <View style={styles.signOut}>
          <Notice text={switchAction.error} />
          <Button label="Sign out" variant="secondary" busy={switchAction.busy} onPress={() => void switchAction.run(signOutCognito)} />
        </View>
      )}
    </Page>
  );
}

const styles = StyleSheet.create({
  identity: { flexDirection: 'row', gap: 13, alignItems: 'center', padding: 15, borderRadius: 15, backgroundColor: color.lilac },
  accountIntro: { paddingTop: 12, paddingBottom: 3 },
  signOut: { gap: 8, marginTop: 12 },
});
