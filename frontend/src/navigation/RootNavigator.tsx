import React, { useEffect, useState } from 'react';
import { NavigationContainer, LinkingOptions } from '@react-navigation/native';
import { createNativeStackNavigator } from '@react-navigation/native-stack';
import { useAuthStore } from '../store/authStore';
import AuthNavigator from './AuthNavigator';
import MainNavigator from './MainNavigator';
import { RootStackParamList } from './types';
import { ActivityIndicator, View } from 'react-native';
import { colors } from '../theme';

const Stack = createNativeStackNavigator<RootStackParamList>();

// Real URLs on the web, so the browser's Back button and refresh work
// Typed loosely: React Navigation's types reject initialRouteName on nested
// configs, which deep links need so the list sits under a detail page.
const linking = {
  prefixes: [] as string[],
  config: {
    screens: {
      Auth: { screens: { Login: 'login', Register: 'register' } },
      Main: {
        screens: {
          Invoices: {
            initialRouteName: 'InvoiceList',
            screens: {
              InvoiceList: '',
              InvoiceDetail: 'documents/:id',
              InvoiceEditor: 'edit',
            },
          },
          Settings: { initialRouteName: 'SettingsHome', screens: { SettingsHome: 'settings', CompanyCredentials: 'settings/company' } },
        },
      },
    },
  },
};

export default function RootNavigator() {
  const { isAuthenticated, loadUser } = useAuthStore();
  // Mount navigation only after the saved session is checked; otherwise the
  // login screen flashes first and a deep link (web refresh) is lost.
  const [ready, setReady] = useState(false);

  useEffect(() => {
    loadUser().finally(() => setReady(true));
  }, []);

  if (!ready) {
    return (
      <View style={{ flex: 1, justifyContent: 'center', alignItems: 'center' }}>
        <ActivityIndicator size="large" color={colors.primary} />
      </View>
    );
  }

  return (
    <NavigationContainer linking={linking as unknown as LinkingOptions<RootStackParamList>} documentTitle={{ formatter: (o, route) => `${o?.title || route?.name || 'Documents'} · PicBox` }}>
      <Stack.Navigator screenOptions={{ headerShown: false }}>
        {isAuthenticated ? (
          <Stack.Screen name="Main" component={MainNavigator} />
        ) : (
          <Stack.Screen name="Auth" component={AuthNavigator} />
        )}
      </Stack.Navigator>
    </NavigationContainer>
  );
}
