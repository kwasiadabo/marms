/**
 * Relationships between all Sequelize models.
 *
 * Every association is declared here in one place so the data model can be reviewed together. All foreign keys use
 * NO ACTION on delete and update: items, their history and the audit evidence must never disappear through a
 * cascading delete, and SQL Server also rejects tables reachable through more than one cascade path. Items are
 * withdrawn and scans marked as deleted instead.
 *
 * @author Kwasi Adabo Boakye
 */

const SAFE = { onDelete: 'NO ACTION', onUpdate: 'NO ACTION' };

/**
 * Declares a many-to-one relationship with non-cascading foreign keys.
 *
 * @param {import('sequelize').ModelStatic} source Model that holds the foreign key.
 * @param {import('sequelize').ModelStatic} target Model being referenced.
 * @param {string} foreignKey Foreign key column on the source model.
 * @param {string} as Alias used when including the related row in queries.
 */
function belongs(source, target, foreignKey, as) {
  source.belongsTo(target, { foreignKey, as, ...SAFE });
}

/**
 * Declares a one-to-many relationship with non-cascading foreign keys.
 *
 * @param {import('sequelize').ModelStatic} source Parent model.
 * @param {import('sequelize').ModelStatic} target Child model that holds the foreign key.
 * @param {string} foreignKey Foreign key column on the child model.
 * @param {string} as Alias used when including the children in queries.
 */
function has(source, target, foreignKey, as) {
  source.hasMany(target, { foreignKey, as, ...SAFE });
}

/**
 * Registers every association between the application models. Called once after all models are defined.
 *
 * @param {Record<string, import('sequelize').ModelStatic>} m All defined models, keyed by model name.
 */
export function applyAssociations(m) {
  /**
   * Declares several "performed by" references from one model to the User model in a single call. The alias is the
   * column name without its "Id" suffix, so `approvedById` becomes `approvedBy`.
   *
   * @param {import('sequelize').ModelStatic} Model Model that holds the user references.
   * @param {...string} keys Foreign key columns.
   */
  const userRefs = (Model, ...keys) => keys.forEach((k) => belongs(Model, m.User, k, k.replace(/Id$/, '')));

  // Identity
  m.User.belongsToMany(m.Role, { through: m.UserRole, foreignKey: 'userId', otherKey: 'roleId', as: 'roles' });
  m.Role.belongsToMany(m.User, { through: m.UserRole, foreignKey: 'roleId', otherKey: 'userId', as: 'users' });
  m.Role.belongsToMany(m.Permission, {
    through: m.RolePermission,
    foreignKey: 'roleId',
    otherKey: 'permissionId',
    as: 'permissions',
  });
  m.Permission.belongsToMany(m.Role, {
    through: m.RolePermission,
    foreignKey: 'permissionId',
    otherKey: 'roleId',
    as: 'roles',
  });
  belongs(m.UserRole, m.User, 'userId', 'user');
  belongs(m.UserRole, m.Role, 'roleId', 'role');
  userRefs(m.UserRole, 'assignedById');
  belongs(m.RolePermission, m.Role, 'roleId', 'role');
  belongs(m.RolePermission, m.Permission, 'permissionId', 'permission');
  belongs(m.UserSession, m.User, 'userId', 'user');
  belongs(m.ActionToken, m.User, 'userId', 'user');
  belongs(m.Notification, m.User, 'userId', 'user');
  belongs(m.NotificationPreference, m.User, 'userId', 'user');

  // System
  belongs(m.AuditEvent, m.User, 'actorUserId', 'actor');
  userRefs(m.SystemSetting, 'updatedById');

  // Items, scans and history
  belongs(m.Item, m.Shelf, 'shelfId', 'shelf');
  has(m.Shelf, m.Item, 'shelfId', 'items');
  belongs(m.Item, m.Unit, 'unitId', 'unit');
  belongs(m.Item, m.RecordClass, 'classId', 'recordClass');

  // Search room.
  belongs(m.SearcherProfile, m.User, 'userId', 'user');
  m.User.hasOne(m.SearcherProfile, { foreignKey: 'userId', as: 'searcherProfile' });
  belongs(m.SearcherProfile, m.User, 'decidedById', 'decidedBy');
  belongs(m.SearcherTicket, m.User, 'userId', 'user');
  has(m.User, m.SearcherTicket, 'userId', 'tickets');
  belongs(m.SearcherTicket, m.Payment, 'paymentId', 'payment');
  belongs(m.SearcherTicket, m.User, 'issuedById', 'issuedBy');
  belongs(m.SearchRoomVisit, m.User, 'userId', 'user');
  belongs(m.SearchRoomVisit, m.SearcherTicket, 'ticketId', 'ticket');
  belongs(m.Production, m.User, 'userId', 'user');
  belongs(m.Production, m.Item, 'itemId', 'item');
  has(m.Item, m.Production, 'itemId', 'productions');
  belongs(m.Production, m.SearchRoomVisit, 'visitId', 'visit');
  belongs(m.Production, m.Request, 'requestId', 'request');
  belongs(m.Production, m.User, 'issuedById', 'issuedBy');
  belongs(m.Production, m.User, 'returnedById', 'returnedBy');
  belongs(m.Production, m.User, 'decidedById', 'decidedBy');
  belongs(m.Payment, m.User, 'payerUserId', 'payer');
  belongs(m.Payment, m.User, 'receivedById', 'receivedBy');
  belongs(m.Payment, m.User, 'voidedById', 'voidedBy');
  belongs(m.Request, m.Payment, 'paymentId', 'payment');
  has(m.RecordClass, m.Item, 'classId', 'items');
  belongs(m.RecordClass, m.Unit, 'unitId', 'unit');
  has(m.Unit, m.RecordClass, 'unitId', 'classes');
  has(m.Unit, m.Item, 'unitId', 'items');
  userRefs(m.Item, 'registeredById', 'cataloguedById', 'submittedById', 'approvedById', 'withdrawnById');
  has(m.Item, m.ItemFile, 'itemId', 'files');
  belongs(m.ItemFile, m.Item, 'itemId', 'item');
  userRefs(m.ItemFile, 'uploadedById', 'ocrCheckedById', 'deletedById');
  has(m.Item, m.ItemEvent, 'itemId', 'events');
  belongs(m.ItemEvent, m.Item, 'itemId', 'item');
  userRefs(m.ItemEvent, 'userId');

  // Requests
  belongs(m.Request, m.User, 'requesterId', 'requester');
  userRefs(m.Request, 'handledById');
  has(m.Request, m.RequestItem, 'requestId', 'requestItems');
  belongs(m.RequestItem, m.Request, 'requestId', 'request');
  belongs(m.RequestItem, m.Item, 'itemId', 'item');
  has(m.Item, m.RequestItem, 'itemId', 'requestItems');
  userRefs(m.RequestItem, 'issuedById', 'returnedById');
  has(m.Request, m.RequestMessage, 'requestId', 'messages');
  belongs(m.RequestMessage, m.Request, 'requestId', 'request');
  belongs(m.RequestMessage, m.User, 'authorId', 'author');

  // Digitisation projects, batches and quality review
  belongs(m.DigitisationProject, m.Unit, 'unitId', 'unit');
  has(m.Unit, m.DigitisationProject, 'unitId', 'projects');
  belongs(m.DigitisationProject, m.QualityProfile, 'qualityProfileId', 'qualityProfile');
  userRefs(m.DigitisationProject, 'approvedById', 'createdById');
  has(m.DigitisationProject, m.DigitisationBatch, 'projectId', 'batches');
  belongs(m.DigitisationBatch, m.DigitisationProject, 'projectId', 'project');
  userRefs(m.DigitisationBatch, 'operatorId', 'qaReviewerId');
  has(m.DigitisationBatch, m.DigitisationItem, 'batchId', 'items');
  belongs(m.DigitisationItem, m.DigitisationBatch, 'batchId', 'batch');
  belongs(m.DigitisationItem, m.Item, 'itemId', 'item');
  has(m.Item, m.DigitisationItem, 'itemId', 'digitisationEntries');
  has(m.DigitisationBatch, m.QualityAssuranceReview, 'batchId', 'reviews');
  belongs(m.QualityAssuranceReview, m.DigitisationBatch, 'batchId', 'batch');
  belongs(m.QualityAssuranceReview, m.DigitisationItem, 'digitisationItemId', 'entry');
  belongs(m.QualityAssuranceReview, m.ItemFile, 'fileId', 'file');
  userRefs(m.QualityAssuranceReview, 'reviewerId');

  // OCR pages and their revisions
  has(m.ItemFile, m.OcrPage, 'fileId', 'ocrPages');
  belongs(m.OcrPage, m.ItemFile, 'fileId', 'file');
  userRefs(m.OcrPage, 'reviewedById');
  has(m.OcrPage, m.OcrRevision, 'pageId', 'revisions');
  belongs(m.OcrRevision, m.OcrPage, 'pageId', 'page');
  userRefs(m.OcrRevision, 'editedById');

  // Safeguarding: the missing register, stocktaking and condition notes.
  belongs(m.MissingRecord, m.Item, 'itemId', 'item');
  has(m.Item, m.MissingRecord, 'itemId', 'missingRecords');
  belongs(m.MissingRecord, m.Stocktake, 'stocktakeId', 'stocktake');
  belongs(m.MissingRecord, m.Production, 'productionId', 'production');
  userRefs(m.MissingRecord, 'reportedById', 'resolvedById');
  belongs(m.Stocktake, m.Unit, 'unitId', 'unit');
  belongs(m.Stocktake, m.RecordClass, 'classId', 'recordClass');
  belongs(m.Stocktake, m.Shelf, 'shelfId', 'shelf');
  userRefs(m.Stocktake, 'startedById', 'completedById');
  has(m.Stocktake, m.StocktakeEntry, 'stocktakeId', 'entries');
  belongs(m.StocktakeEntry, m.Stocktake, 'stocktakeId', 'stocktake');
  belongs(m.StocktakeEntry, m.Item, 'itemId', 'item');
  userRefs(m.StocktakeEntry, 'checkedById');
  belongs(m.ConditionNote, m.Item, 'itemId', 'item');
  has(m.Item, m.ConditionNote, 'itemId', 'conditionNotes');
  userRefs(m.ConditionNote, 'recordedById');

  // Accessions: what was received, from whom, and the records made from it.
  belongs(m.DepositingBody, m.Unit, 'unitId', 'unit');
  belongs(m.Accession, m.DepositingBody, 'depositingBodyId', 'depositingBody');
  has(m.DepositingBody, m.Accession, 'depositingBodyId', 'accessions');
  belongs(m.Accession, m.Unit, 'unitId', 'unit');
  userRefs(m.Accession, 'createdById', 'receivedById', 'submittedById', 'decidedById');
  has(m.Accession, m.AccessionItem, 'accessionId', 'items');
  belongs(m.AccessionItem, m.Accession, 'accessionId', 'accession');
  belongs(m.AccessionItem, m.Item, 'itemId', 'item');
  has(m.Accession, m.AccessionDocument, 'accessionId', 'documents');
  userRefs(m.AccessionDocument, 'uploadedById');
  belongs(m.Item, m.Accession, 'accessionId', 'accession');
  has(m.Accession, m.Item, 'accessionId', 'records');

  // Audio-visual recordings and their transcription and translation.
  belongs(m.Recording, m.Item, 'itemId', 'item');
  m.Item.hasOne(m.Recording, { foreignKey: 'itemId', as: 'recording', ...SAFE });
  userRefs(m.Recording, 'uploadedById', 'transcriberId', 'translatorId', 'assignedById');
  has(m.Recording, m.RecordingSegment, 'recordingId', 'segments');
  belongs(m.RecordingSegment, m.Recording, 'recordingId', 'recording');
  userRefs(m.RecordingSegment, 'twiEditedById', 'englishEditedById');
  has(m.RecordingSegment, m.SegmentRevision, 'segmentId', 'revisions');
  belongs(m.SegmentRevision, m.RecordingSegment, 'segmentId', 'segment');
  belongs(m.SegmentRevision, m.Recording, 'recordingId', 'recording');
  userRefs(m.SegmentRevision, 'userId');
}
