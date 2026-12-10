/**
 * Sequelize model definitions for system-wide records: the audit trail, library settings and the counters behind
 * human-readable reference numbers.
 *
 * The audit trail is append-only (a database trigger refuses updates and deletes) and each event carries a hash of
 * the previous one, so any tampering breaks the chain and is detectable.
 *
 * @author Kwasi Adabo Boakye
 */

import { DataTypes, pk, fk, str, req, bool, int, date, status, json } from './_helpers.js';

/**
 * Defines the system models on the given connection.
 *
 * @param {import('sequelize').Sequelize} sequelize Connection to define the models on.
 * @returns {Record<string, import('sequelize').ModelStatic>} The defined models keyed by name.
 */
export default function defineSystem(sequelize) {
  const AuditEvent = sequelize.define(
    'AuditEvent',
    {
      seq: { type: DataTypes.BIGINT, autoIncrement: true, primaryKey: true },
      eventId: { type: DataTypes.UUID, defaultValue: DataTypes.UUIDV4, allowNull: false },
      occurredAt: date({ allowNull: false }),
      actorType: status(['user', 'system', 'anonymous']),
      actorUserId: fk(),
      actorLabel: str(320),
      action: req(120),
      resourceType: str(60),
      resourceId: str(64),
      outcome: status(['success', 'failure', 'denied']),
      correlationId: str(64),
      ipAddress: str(64),
      userAgent: str(500),
      before: json('before', null),
      after: json('after', null),
      reason: str(2000),
      metadata: json('metadata', null),
      sensitive: bool(false),
      prevHash: str(64),
      hash: str(64),
      // 1 = legacy unkeyed SHA-256 chain; 2 = keyed HMAC-SHA256 chain. New events are always written as version 2.
      hashVersion: int(1, { allowNull: false }),
    },
    {
      timestamps: false,
      indexes: [
        { unique: true, fields: ['eventId'] },
        { fields: ['occurredAt'] },
        { fields: ['actorUserId'] },
        { fields: ['resourceType', 'resourceId'] },
        { fields: ['action'] },
      ],
    },
  );

  const SystemSetting = sequelize.define(
    'SystemSetting',
    {
      id: pk(),
      key: req(120),
      category: req(60),
      value: json('value', null),
      description: str(1000),
      isSecret: bool(false),
      updatedById: fk(),
    },
    { indexes: [{ unique: true, fields: ['key'] }] },
  );

  // Atomic counters for reference numbers such as MA/2026/0001 (items) and REQ/2026/0001 (requests).
  const ReferenceSequence = sequelize.define(
    'ReferenceSequence',
    {
      id: pk(),
      scope: req(120),
      nextValue: int(1),
    },
    { indexes: [{ unique: true, fields: ['scope'] }] },
  );

  return { AuditEvent, SystemSetting, ReferenceSequence };
}
