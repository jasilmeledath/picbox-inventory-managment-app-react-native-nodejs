import React from 'react';
import { createNativeStackNavigator } from '@react-navigation/native-stack';
import { colors } from '../theme';
import { InvoiceStackParamList } from './types';
import InvoiceListScreen from '../screens/invoices/InvoiceListScreen';
import InvoiceDetailScreen from '../screens/invoices/InvoiceDetailScreen';
import InvoiceEditorScreen from '../screens/invoices/InvoiceEditorScreen';

const Stack = createNativeStackNavigator<InvoiceStackParamList>();

export default function InvoiceNavigator() {
  return (
    <Stack.Navigator
      screenOptions={{
        headerStyle: { backgroundColor: colors.primary },
        headerTintColor: '#FFFFFF',
        headerTitleStyle: { fontWeight: 'bold' },
      }}
    >
      <Stack.Screen name="InvoiceList" component={InvoiceListScreen} options={{ title: 'Documents' }} />
      <Stack.Screen name="InvoiceDetail" component={InvoiceDetailScreen} options={{ title: '' }} />
      <Stack.Screen name="InvoiceEditor" component={InvoiceEditorScreen} options={{ title: '' }} />
    </Stack.Navigator>
  );
}
