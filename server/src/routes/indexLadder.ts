import { Router } from 'express';
import { prisma } from '../lib/prisma.js';
import {
  CATCH_ALL, ENGLISH_SECTIONS, TELUGU_SECTIONS, compareNames,
} from '../services/indexing.js';

export const indexRouter = Router();

/** The whole ladder, empty sections included — the book has a page for every letter. */
indexRouter.get('/index', async (req, res, next) => {
  try {
    const script = req.query.script === 'en' ? 'en' : 'te';
    const customers = await prisma.customer.findMany({
      select: {
        id: true, nameTe: true, nameEn: true, pageNumber: true,
        currentBalance: true, village: true, status: true,
        sectionTe: true, sectionEn: true,
      },
    });

    const letters = script === 'en' ? ENGLISH_SECTIONS : TELUGU_SECTIONS;
    const sections = letters.map((section) => ({
      section,
      customers: customers
        .filter((c) => (script === 'en' ? c.sectionEn : c.sectionTe) === section)
        .sort((a, b) =>
          script === 'en'
            ? compareNames(a.nameEn, b.nameEn, 'en')
            : compareNames(a.nameTe, b.nameTe, 'te'),
        ),
    }));

    // Telugu ladder has no '#' page of its own; strays are appended to the last section.
    if (script === 'te') {
      const strays = customers.filter((c) => c.sectionTe === CATCH_ALL);
      if (strays.length) sections[sections.length - 1].customers.push(...strays);
    }

    res.json({ script, sections });
  } catch (e) {
    next(e);
  }
});
