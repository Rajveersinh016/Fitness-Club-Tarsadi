/**
 * Fitness Club Tarsadi — System & Database Constants
 * Defines worksheet schemas, column headers, ID prefixes, and user roles.
 */
'use strict';

const WORKSHEETS = {
  MEMBERS: 'Members',
  MEMBERSHIPS: 'Memberships',
  PAYMENTS: 'Payments',
  INQUIRIES: 'Inquiries',
  REMINDERS: 'Reminders',
  MESSAGES: 'Messages',
  SETTINGS: 'Settings',
  ADMIN_USERS: 'AdminUsers'
};

const SHEET_HEADERS = {
  [WORKSHEETS.MEMBERS]: [
    'id', 'memberId', 'name', 'phone', 'email', 'gender', 'age',
    'bloodGroup', 'address', 'emergencyContact', 'planId', 'membership',
    'joinDate', 'expiryDate', 'feeAmount', 'paidAmount', 'pendingAmount',
    'feeStatus', 'feeDueDate', 'status', 'notes', 'createdAt', 'updatedAt',
    // Additive column (appended last so existing column order is never disturbed).
    // Persisted advance credit from overpayments — see DB-01 / FIN-02.
    'advanceCredit'
  ],
  [WORKSHEETS.MEMBERSHIPS]: [
    'id', 'name', 'durationMonths', 'price', 'feeAmount', 'features', 'createdAt', 'updatedAt'
  ],
  [WORKSHEETS.PAYMENTS]: [
    'id', 'memberId', 'memberName', 'amount', 'date', 'method',
    'reference', 'plan', 'status', 'dueDate', 'notes', 'createdAt', 'updatedAt'
  ],
  [WORKSHEETS.INQUIRIES]: [
    'id', 'name', 'phone', 'email', 'plan', 'message', 'date',
    'status', 'convertedMemberId', 'notes', 'createdAt', 'updatedAt'
  ],
  [WORKSHEETS.REMINDERS]: [
    'id', 'memberId', 'reminderType', 'channel', 'targetDate', 'campaignId', 'status', 'sentAt'
  ],
  [WORKSHEETS.MESSAGES]: [
    'id', 'recipient', 'subject', 'template', 'channel', 'status',
    'provider', 'providerId', 'errorDetails', 'sentAt'
  ],
  [WORKSHEETS.SETTINGS]: [
    'key', 'value', 'updatedAt'
  ],
  [WORKSHEETS.ADMIN_USERS]: [
    'id', 'username', 'passwordHash', 'role', 'fullName', 'email', 'status', 'lastLogin', 'createdAt', 'updatedAt',
    // Additive columns (appended last so existing column order is never disturbed).
    // sessionVersion: bumped on password change so older tokens can be rejected.
    // lockedUntil: durable brute-force lockout marker (survives cold starts).
    'sessionVersion', 'lockedUntil'
  ]
};

const ID_PREFIXES = {
  [WORKSHEETS.MEMBERS]: 'GYM',
  [WORKSHEETS.MEMBERSHIPS]: 'PLN',
  [WORKSHEETS.PAYMENTS]: 'RCP',
  [WORKSHEETS.INQUIRIES]: 'INQ',
  [WORKSHEETS.REMINDERS]: 'REM',
  [WORKSHEETS.MESSAGES]: 'MSG',
  [WORKSHEETS.ADMIN_USERS]: 'USR'
};

const ROLES = {
  SUPER_ADMIN: 'Super Admin',
  MANAGER: 'Manager',
  STAFF: 'Staff'
};

const MEMBER_STATUS = {
  ACTIVE: 'Active',
  EXPIRED: 'Expired',
  IRREGULAR: 'Irregular'
};

const FEE_STATUS = {
  PAID: 'Paid',
  PARTIAL: 'Partial',
  PENDING: 'Pending',
  OVERDUE: 'Overdue'
};

const INQUIRY_STATUS = {
  NEW: 'New',
  CONTACTED: 'Contacted',
  CONVERTED: 'Converted',
  CLOSED: 'Closed'
};

module.exports = {
  WORKSHEETS,
  SHEET_HEADERS,
  ID_PREFIXES,
  ROLES,
  MEMBER_STATUS,
  FEE_STATUS,
  INQUIRY_STATUS
};

