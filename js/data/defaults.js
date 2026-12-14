import { createId } from '../utils/id.js';
import { addDaysISO, todayISO, makeLocalTimestamp } from '../utils/date.js';
import { getMinorFactor } from '../utils/money.js';

export const ACCOUNT_TYPES = [
  { id: 'cash', label: 'Cash', icon: 'wallet', defaultColor: '#10b981' },
  { id: 'bank', label: 'Bank Account', icon: 'bank', defaultColor: '#3b82f6' },
  { id: 'mobile_wallet', label: 'Mobile Wallet', icon: 'smartphone', defaultColor: '#ef4444' },
  { id: 'card', label: 'Card', icon: 'card', defaultColor: '#8b5cf6' },
  { id: 'savings', label: 'Savings', icon: 'piggy', defaultColor: '#f59e0b' },
];

export const CATEGORY_COLORS = [
  '#10b981', '#0ea5e9', '#6366f1', '#8b5cf6', '#ec4899',
  '#ef4444', '#f97316', '#f59e0b', '#14b8a6', '#64748b',
];

export const CATEGORY_ICONS = [
  'utensils', 'shoppingBag', 'car', 'home', 'bolt', 'phone',
  'heart', 'film', 'graduation', 'gift', 'coffee', 'clothes',
  'briefcase', 'trendingUp', 'coins', 'piggy', 'wallet', 'bank',
  'smartphone', 'card', 'tag', 'repeat', 'handshake', 'star',
];

export function getDefaultCategories() {
  return [
    // Expense categories
    { id: 'cat_food', name: 'Food & Groceries', type: 'expense', icon: 'utensils', color: '#f97316', isSystem: true, archived: false, sortOrder: 1 },
    { id: 'cat_coffee', name: 'Dining & Coffee', type: 'expense', icon: 'coffee', color: '#d97706', isSystem: true, archived: false, sortOrder: 2 },
    { id: 'cat_transport', name: 'Transport & Fuel', type: 'expense', icon: 'car', color: '#2563eb', isSystem: true, archived: false, sortOrder: 3 },
    { id: 'cat_bills', name: 'Bills & Utilities', type: 'expense', icon: 'bolt', color: '#ca8a04', isSystem: true, archived: false, sortOrder: 4 },
    { id: 'cat_housing', name: 'Rent & Home', type: 'expense', icon: 'home', color: '#6366f1', isSystem: true, archived: false, sortOrder: 5 },
    { id: 'cat_shopping', name: 'Shopping', type: 'expense', icon: 'shoppingBag', color: '#ec4899', isSystem: true, archived: false, sortOrder: 6 },
    { id: 'cat_phone', name: 'Phone & Internet', type: 'expense', icon: 'phone', color: '#0ea5e9', isSystem: true, archived: false, sortOrder: 7 },
    { id: 'cat_health', name: 'Health & Pharmacy', type: 'expense', icon: 'heart', color: '#ef4444', isSystem: true, archived: false, sortOrder: 8 },
    { id: 'cat_fun', name: 'Entertainment', type: 'expense', icon: 'film', color: '#8b5cf6', isSystem: true, archived: false, sortOrder: 9 },
    { id: 'cat_education', name: 'Education', type: 'expense', icon: 'graduation', color: '#14b8a6', isSystem: true, archived: false, sortOrder: 10 },
    { id: 'cat_gifts', name: 'Family & Gifts', type: 'expense', icon: 'gift', color: '#f43f5e', isSystem: true, archived: false, sortOrder: 11 },
    { id: 'cat_other_exp', name: 'Other Expense', type: 'expense', icon: 'tag', color: '#64748b', isSystem: true, archived: false, sortOrder: 99 },

    // Income categories
    { id: 'cat_salary', name: 'Salary', type: 'income', icon: 'briefcase', color: '#10b981', isSystem: true, archived: false, sortOrder: 1 },
    { id: 'cat_freelance', name: 'Freelance & Side Job', type: 'income', icon: 'trendingUp', color: '#0ea5e9', isSystem: true, archived: false, sortOrder: 2 },
    { id: 'cat_bonus', name: 'Bonus & Gifts', type: 'income', icon: 'gift', color: '#8b5cf6', isSystem: true, archived: false, sortOrder: 3 },
    { id: 'cat_refund', name: 'Refund & Cashback', type: 'income', icon: 'coins', color: '#14b8a6', isSystem: true, archived: false, sortOrder: 4 },
    { id: 'cat_other_inc', name: 'Other Income', type: 'income', icon: 'star', color: '#64748b', isSystem: true, archived: false, sortOrder: 99 },
  ];
}

export function buildSampleDataset(baseCurrency = 'EGP') {
  const today = todayISO();
  const now = Date.now();
  const factor = getMinorFactor(baseCurrency);
  const m = (major) => Math.round(major * factor);

  const accCash = {
    id: createId('acc'),
    name: 'Cash Wallet',
    type: 'cash',
    currency: baseCurrency,
    initialBalance: m(1500),
    color: '#10b981',
    icon: 'wallet',
    archived: false,
    includeInNetWorth: true,
    createdAt: now,
    updatedAt: now,
  };
  const accBank = {
    id: createId('acc'),
    name: 'Bank Account',
    type: 'bank',
    currency: baseCurrency,
    initialBalance: m(14500),
    color: '#3b82f6',
    icon: 'bank',
    archived: false,
    includeInNetWorth: true,
    createdAt: now,
    updatedAt: now,
  };
  const accMobile = {
    id: createId('acc'),
    name: 'Mobile Wallet',
    type: 'mobile_wallet',
    currency: baseCurrency,
    initialBalance: m(2200),
    color: '#ef4444',
    icon: 'smartphone',
    archived: false,
    includeInNetWorth: true,
    createdAt: now,
    updatedAt: now,
  };

  const makeTx = (daysAgo, type, amount, accountId, categoryId, note, time = '12:00', extra = {}) => {
    const date = addDaysISO(today, -daysAgo);
    return {
      id: createId('tx'),
      type,
      amount,
      currency: baseCurrency,
      accountId,
      toAccountId: extra.toAccountId || null,
      toAmount: extra.toAmount ?? null,
      toCurrency: extra.toCurrency || null,
      categoryId: type === 'transfer' ? null : categoryId,
      date,
      time,
      timestamp: makeLocalTimestamp(date, time),
      note,
      tags: extra.tags || [],
      recurringId: null,
      debtId: null,
      goalId: null,
      createdAt: now,
      updatedAt: now,
    };
  };

  const transactions = [
    makeTx(12, 'income', m(18000), accBank.id, 'cat_salary', 'Monthly salary', '09:00'),
    makeTx(11, 'expense', m(4500), accBank.id, 'cat_housing', 'Apartment rent', '11:30'),
    makeTx(10, 'transfer', m(2000), accBank.id, null, 'ATM cash withdrawal', '14:15', {
      toAccountId: accCash.id,
      toAmount: m(2000),
      toCurrency: baseCurrency,
    }),
    makeTx(9, 'expense', m(845.5), accCash.id, 'cat_food', 'Weekly supermarket groceries', '18:20'),
    makeTx(7, 'expense', m(350), accMobile.id, 'cat_phone', 'Home fiber internet', '10:05'),
    makeTx(6, 'expense', m(260), accCash.id, 'cat_transport', 'Uber & metro rides', '20:10'),
    makeTx(5, 'income', m(3200), accBank.id, 'cat_freelance', 'Logo design milestone', '16:40'),
    makeTx(4, 'expense', m(145), accCash.id, 'cat_coffee', 'Coffee with friends', '19:00'),
    makeTx(3, 'expense', m(620), accBank.id, 'cat_bills', 'Electricity bill', '13:00'),
    makeTx(2, 'expense', m(490), accCash.id, 'cat_food', 'Fresh produce & bakery', '17:35'),
    makeTx(1, 'expense', m(310), accMobile.id, 'cat_health', 'Pharmacy vitamins', '15:25'),
    makeTx(0, 'expense', m(95), accCash.id, 'cat_coffee', 'Morning latte & croissant', '09:30'),
  ];

  const budgets = [
    {
      id: createId('bdg'),
      categoryId: '__all__',
      amount: m(12000),
      currency: baseCurrency,
      period: 'monthly',
      warnAtPercent: 80,
      createdAt: now,
      updatedAt: now,
    },
    {
      id: createId('bdg'),
      categoryId: 'cat_food',
      amount: m(3000),
      currency: baseCurrency,
      period: 'monthly',
      warnAtPercent: 80,
      createdAt: now,
      updatedAt: now,
    },
    {
      id: createId('bdg'),
      categoryId: 'cat_coffee',
      amount: m(800),
      currency: baseCurrency,
      period: 'monthly',
      warnAtPercent: 80,
      createdAt: now,
      updatedAt: now,
    },
  ];

  const goals = [
    {
      id: createId('goal'),
      name: 'Emergency Fund',
      targetAmount: m(30000),
      savedAmount: m(10500),
      currency: baseCurrency,
      deadline: addDaysISO(today, 180),
      icon: 'piggy',
      color: '#10b981',
      completed: false,
      createdAt: now,
      updatedAt: now,
    },
    {
      id: createId('goal'),
      name: 'Summer Trip',
      targetAmount: m(12000),
      savedAmount: m(3600),
      currency: baseCurrency,
      deadline: addDaysISO(today, 120),
      icon: 'star',
      color: '#0ea5e9',
      completed: false,
      createdAt: now,
      updatedAt: now,
    },
  ];

  const rentDue = addDaysISO(today, 18);
  const recurring = [
    {
      id: createId('rec'),
      title: 'Home Internet',
      type: 'expense',
      amount: m(350),
      currency: baseCurrency,
      accountId: accMobile.id,
      toAccountId: null,
      categoryId: 'cat_phone',
      frequency: 'monthly',
      interval: 1,
      anchorDay: Number(today.slice(8, 10)),
      nextDueDate: today,
      remindDaysBefore: 2,
      autoPost: false,
      active: true,
      note: 'WE Home Fiber',
      lastPostedDate: null,
      createdAt: now,
      updatedAt: now,
    },
    {
      id: createId('rec'),
      title: 'Apartment Rent',
      type: 'expense',
      amount: m(4500),
      currency: baseCurrency,
      accountId: accBank.id,
      toAccountId: null,
      categoryId: 'cat_housing',
      frequency: 'monthly',
      interval: 1,
      anchorDay: Number(rentDue.slice(8, 10)),
      nextDueDate: rentDue,
      remindDaysBefore: 3,
      autoPost: false,
      active: true,
      note: 'Monthly rent transfer',
      lastPostedDate: null,
      createdAt: now,
      updatedAt: now,
    },
  ];

  const debts = [
    {
      id: createId('debt'),
      personName: 'Omar',
      direction: 'owed_to_me',
      principalAmount: m(1200),
      paidAmount: m(400),
      currency: baseCurrency,
      dueDate: addDaysISO(today, 10),
      note: 'Shared dinner & concert tickets',
      status: 'open',
      payments: [
        {
          id: createId('pay'),
          amount: m(400),
          date: addDaysISO(today, -4),
          accountId: accCash.id,
          transactionId: null,
          note: 'First part paid in cash',
        },
      ],
      createdAt: now,
      updatedAt: now,
    },
    {
      id: createId('debt'),
      personName: 'Salma',
      direction: 'i_owe',
      principalAmount: m(650),
      paidAmount: 0,
      currency: baseCurrency,
      dueDate: addDaysISO(today, 5),
      note: 'Group birthday gift split',
      status: 'open',
      payments: [],
      createdAt: now,
      updatedAt: now,
    },
  ];

  return {
    accounts: [accCash, accBank, accMobile],
    transactions,
    budgets,
    goals,
    recurring,
    debts,
  };
}
