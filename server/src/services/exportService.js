/**
 * Pipeline snapshot as CSV (Goal 7).
 *
 * Scope: applications still moving through the pipeline (APPLIED, SCREENING,
 * INTERVIEW, OFFER) in openings that are OPEN and not archived.
 */
const prisma = require('../lib/prisma');
const { ACTIVE_STAGES } = require('./pipelineService');

const DAY_MS = 24 * 60 * 60 * 1000;

const COLUMNS = [
  'Application ID',
  'Candidate Name',
  'Candidate Email',
  'Job Opening',
  'Department',
  'Current Stage',
  'Source',
  'Days in Stage',
  'Applied Date',
  'Assigned Interviewers',
];

/**
 * RFC 4180 escaping: wrap in quotes when the value has a comma, quote or line
 * break, and double any quotes inside. Values starting with = + - @ are
 * prefixed with ' so spreadsheet apps don't run them as formulas (candidate
 * names and emails are user-supplied).
 */
function csvField(value) {
  let s = value === null || value === undefined ? '' : String(value);
  if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`;
  return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

const csvRow = (values) => values.map(csvField).join(',');

async function buildPipelineCsv(now = new Date()) {
  const applications = await prisma.application.findMany({
    where: {
      currentStage: { in: ACTIVE_STAGES },
      jobOpening: { isArchived: false, status: 'OPEN' },
    },
    include: {
      jobOpening: { select: { title: true, department: true } },
      interviewers: { select: { interviewer: { select: { name: true } } }, orderBy: { assignedAt: 'asc' } },
    },
    orderBy: [{ jobOpening: { title: 'asc' } }, { createdAt: 'asc' }],
  });

  const rows = applications.map((a) =>
    csvRow([
      a.id,
      a.candidateName,
      a.candidateEmail,
      a.jobOpening.title,
      a.jobOpening.department,
      a.currentStage,
      a.source,
      Math.floor((now - a.stageEnteredAt) / DAY_MS),
      a.createdAt.toISOString().slice(0, 10),
      a.interviewers.map((i) => i.interviewer.name).join('; '),
    ])
  );

  // CRLF line endings per RFC 4180; the BOM makes Excel read UTF-8 names correctly.
  return { csv: `﻿${[csvRow(COLUMNS), ...rows].join('\r\n')}\r\n`, rowCount: rows.length };
}

module.exports = { buildPipelineCsv, csvField, COLUMNS };
