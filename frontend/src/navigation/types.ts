import { NavigatorScreenParams } from '@react-navigation/native';
import { NativeStackScreenProps } from '@react-navigation/native-stack';
import { BottomTabScreenProps } from '@react-navigation/bottom-tabs';

// Auth Stack
export type AuthStackParamList = {
  Login: undefined;
  Register: undefined;
};

// Main Tab Navigator
export type MainTabParamList = {
  Invoices: NavigatorScreenParams<InvoiceStackParamList>;
  Settings: undefined;
};

// Quotations, estimates and invoices
export type InvoiceStackParamList = {
  InvoiceList: undefined;
  InvoiceDetail: { id: string };
  InvoiceEditor: { id?: string; type?: 'quotation' | 'estimate' | 'final' };
};

// Root Navigator
export type RootStackParamList = {
  Auth: NavigatorScreenParams<AuthStackParamList>;
  Main: NavigatorScreenParams<MainTabParamList>;
};

export type AuthStackScreenProps<T extends keyof AuthStackParamList> =
  NativeStackScreenProps<AuthStackParamList, T>;

export type MainTabScreenProps<T extends keyof MainTabParamList> =
  BottomTabScreenProps<MainTabParamList, T>;

export type InvoiceStackScreenProps<T extends keyof InvoiceStackParamList> =
  NativeStackScreenProps<InvoiceStackParamList, T>;

declare global {
  namespace ReactNavigation {
    interface RootParamList extends RootStackParamList {}
  }
}
