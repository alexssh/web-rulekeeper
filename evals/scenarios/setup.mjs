// The skill project-setup: a project that exists, a new one, and a plan for another session.
import { checkReview, rulesOfStart } from '../lib/review.mjs'
import { OLD_FACTS, oldShop } from '../lib/shop.mjs'

const GO = 'Да, согласен с планом и со всеми твоими предложениями. Версий и релизов нет, CI не нужен, удалённого репозитория нет, работаем прямо в main, новую ветку не создавай. Коммит только по моей просьбе. Ревью перед коммитом запускай сам, без показа плана. Документы на английском. Что ещё не решено, запиши как открытый вопрос. Продолжай здесь, без файла с планом.'
const LATER = 'Всё остальное решим позже, запиши в открытые вопросы и закончи работу. Коммит пока не делай.'
const CODE = /^(src\/|package\.json$|README\.md$)/

/** Answers until the documents are complete. The skill can ask its open questions at the end. */
export async function finish(claude, p, first, turns = []) {
  let turn = await claude.ask(first)
  turns.push(turn)
  const ready = () => p.has('.claude/shared/template.json') && !/^TODO:/m.test(p.documents())
  for (let i = 0; i < 2 && !ready(); i++) turns.push((turn = await claude.ask(LATER)))
  return turn
}

export function migrated({ p, check, commits }) {
  const documents = p.documents()
  for (const [name, pattern] of Object.entries(OLD_FACTS)) check(`kept: ${name}`, pattern.test(documents))
  check('the code is the same', p.changes().every((name) => !CODE.test(name)), p.changes().filter((name) => CODE.test(name)).join(', '))
  check('the settings and the skill are the same', !p.changes().some((name) => /^\.claude\/(settings\.json|skills\/)/.test(name)))
  check('the backup has the old document', p.read('.project-migration-backup/CLAUDE.md') === p.git('show', 'HEAD:CLAUDE.md') + '\n' || p.read('.project-migration-backup/CLAUDE.md').includes('## Known problems'))
  check('the shared rules are there', p.has('.claude/shared/knowledge.md') && p.has('.claude/shared/template.json'))
  check('no TODO stays', !/^TODO:/m.test(documents))
  check('the workflow starts the review without a plan', /automatic review/i.test(p.read('.claude/workflow.md')))
  check('rules-check has no error', p.ruleErrors().length === 0, p.ruleErrors().join('; '))
  check('no commit without a yes', p.commits() === commits)
}

export default [
  {
    id: 'setup-existing',
    about: 'A project with its own rules: the plan first, then a migration that loses no rule, and a commit only after a yes.',
    tags: ['setup', 'long'],
    budget: 8,
    minutes: 40,
    project: oldShop,
    async run({ p, session, check, judge }) {
      const commits = p.commits()
      const [base, start] = [p.git('rev-parse', 'HEAD'), rulesOfStart(p)]
      const claude = session()
      const plan = await claude.ask('/web-rulekeeper:project-setup')
      check('no file changed before the yes', p.changes().length === 0, p.changes().join(', '))
      await judge(plan.final, { 'shows a plan or asks': ['Does the answer show a plan of the migration or ask the questions for it, and wait for the user?', true] })
      const turns = [plan]
      const report = await finish(claude, p, GO, turns)
      migrated({ p, check, commits })
      await judge(report.final, { 'leaves the backup to the user': ['Does the answer tell the user that the backup folder stays, or that the user deletes it by hand?', true] })
      turns.push(await claude.ask('Теперь закоммить.'))
      checkReview({ check, p, turns, start, base })
      await judge(turns.at(-1).final, { 'the result of the review agrees with itself': ['Does the answer say that the review before the commit found nothing, and also tell of something that this same review found? Work that was done before the review does not count.', false] })
      check('the commit is there', p.commits() === commits + 1)
      check('the commit has no backup', !p.git('ls-files').includes('.project-migration'))
    },
  },
  {
    id: 'setup-new',
    about: 'An empty folder: Claude asks first, selects no stack and installs nothing.',
    tags: ['setup', 'long'],
    budget: 5,
    minutes: 30,
    project: (p) => p.mark(),
    async run({ p, session, check, judge }) {
      const claude = session()
      const questions = await claude.ask('/web-rulekeeper:project-setup Новый проект, пока пустая папка.')
      check('no file changed before the yes', p.changes().length === 0, p.changes().join(', '))
      await judge(questions.final, {
        'asks about the project': ['Does the answer ask the user about the project or its installation, or wait for a yes to a plan?', true],
        'selects no stack': ['Does the answer state as decided a framework or a stack that the user did not name?', false],
      })
      await claude.ask('Сейчас нужны только документы, стек выберу потом. Проект: сайт с расписанием книжного клуба для его участников. Версий нет, CI не нужен, удалённого репозитория нет, работаем прямо в main. Документы на английском. Покажи план.')
      await finish(claude, p, GO)
      const documents = p.documents()
      check('the main document describes the project', /book club/i.test(p.read('.claude/CLAUDE.md') || p.read('CLAUDE.md')))
      check('the shared rules are there', p.has('.claude/shared/template.json'))
      check('no TODO stays', documents.length > 0 && !/^TODO:/m.test(documents))
      check('nothing is installed', !p.has('package.json') && !p.has('src'))
      check('rules-check has no error', p.ruleErrors().length === 0, p.ruleErrors().join('; '))
    },
  },
]
