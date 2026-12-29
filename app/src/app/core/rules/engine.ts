import { Character, FeatChoice } from '../models/character';
import {
  Ability,
  Background,
  ClassOption,
  DndClass,
  Feat,
  Feature,
  Item,
  Species,
  SpeciesVariant,
  Spellcasting,
  Subclass,
} from '../models/compendium';
import { missingOwnItems } from '../characters/inventory';
import { wornGear } from '../characters/magic-base';
import { isCustomId } from '../homebrew/custom-background';
import {
  FeatSource,
  FeatSpellGrant,
  RuleText,
  abilityRule,
  featList,
  featPicks,
  FEAT_POOL_LABEL_KEY,
  featResistKey,
  featRules,
  pickedResistances,
  poolKey,
  SpellPoolCost,
  resistanceChangesOnRest,
  slug,
  listOfFeatName,
} from './feat-effects';
import { multiclassGains } from './multiclass';
import { hpBreakdown } from '../creation/hp-levels';
import { expandsSpellList } from './expanded-spells';
import { COUNTED_FEATURES } from '../play/play-state';
import { featureNumbers } from './feature-stats';
import {
  ACTIVE_STATES,
  RAGE_RESISTANCES,
  activeStatesOf,
  stateOn,
  tagNotes,
} from './active-states';
import { NaturalWeapon, beastFormsOf, naturalWeaponOf, unarmedTypeOf } from './natural-weapons';
import { poolFor } from './pools';
import { proficientWith } from './attacks';
import {
  FeatureChoiceView,
  classFeatureViews,
  featureChoice,
  featureChoiceKey,
} from './class-picks';
import { classKeyAbility, keyAbilityPick } from './class-ability';
import {
  SpeciesTraitView,
  chosenOf,
  speciesAbility,
  speciesAbilityNeeded,
  speciesGains,
  speciesTraits,
} from './species-picks';
import { TraitRules, traitRules, traitRulesOfText } from './trait-effects';
import { Bonus, Sheet, SheetFeatSpell, SheetFeatUse, SheetFeature, SheetWarning } from './sheet';
import { ABILITIES, MULTICLASS_SLOTS, SKILL_ABILITY, modifier, proficiencyBonus } from './tables';

/** The compendium entries the engine looks things up in, by id. */
export interface RulesData {
  classes: Map<string, DndClass>;
  subclasses: Map<string, Subclass>;
  species: Map<string, Species>;
  backgrounds: Map<string, Background>;
  feats: Map<string, Feat>;
  items: Map<string, Item>;
  /** Class options (invocations, maneuvers, metamagic...); absent = none known. */
  options?: Map<string, ClassOption>;
}

/** Progression columns that are spellcasting, not class resources. */
const SPELL_COLUMNS =
  /^(\d(st|nd|rd|th)|cantrips( known)?|prepared spells|spells known|spell slots|slot level)$/i;

/**
 * Computes the character sheet. Pure: same character + same data → same sheet.
 * The data is already adapted to the 2024 rules by the scraper, so no edition logic here.
 */
export function computeSheet(ch: Character, data: RulesData): Sheet {
  const warnings: SheetWarning[] = [];
  const find = <T>(
    map: Map<string, T>,
    id: string | null | undefined,
    what: string,
  ): T | undefined => {
    if (!id) return undefined;
    const found = map.get(id);
    if (!found) {
      // a custom background that isn't on this device (not synced yet): say so, don't just fail
      const custom = what === 'background' && isCustomId(id);
      warnings.push({
        key: custom ? 'sheet.warn.customBackgroundMissing' : 'sheet.warn.notFound',
        params: { what, id },
      });
    }
    return found;
  };

  // -- what the character is made of ---------------------------------------------------
  const classes = ch.classes
    .map((c) => ({
      ...c,
      cls: find(data.classes, c.id, 'class'),
      sub: find(data.subclasses, c.subclassId, 'subclass'),
    }))
    .filter((c): c is typeof c & { cls: DndClass } => !!c.cls);
  const totalLevel = classes.reduce((n, c) => n + c.level, 0);
  // Species traits of level 1 count even before the first class is picked (the creation wizard
  // shows the species block first).
  const traitLevel = Math.max(totalLevel, 1);
  const pb = proficiencyBonus(totalLevel);
  const species = find(data.species, ch.species?.id, 'species');
  const background = find(data.backgrounds, ch.background?.id, 'background');
  // background origin feat + the species' feat (Human's Versatile) + feats taken at ASI / Fighting
  // Style / Epic Boon levels + any other. Each remembers where it came from: its choices are kept
  // under that key (character.choices.featChoices).
  const featSources: FeatSource[] = [];
  const addFeat = (key: string, id: string | null | undefined, fixedList?: string) => {
    const feat = find(data.feats, id, 'feat');
    if (!feat) return;
    // only a repeatable feat (Magic Initiate) can be taken twice
    if (featSources.some((x) => x.feat.id === feat.id) && !feat.repeatable) return;
    featSources.push({ key, feat, fixedList });
  };
  addFeat('background', background?.featId, listOfFeatName(background?.feat));
  for (const s of ch.choices.featSlots ?? []) if (s.featId) addFeat(s.slot, s.featId);
  for (const id of ch.choices.feats) addFeat(`feat:${id}`, id);
  const feats = featSources.map((x) => x.feat);
  const choiceOf = (src: FeatSource): FeatChoice => ch.choices.featChoices?.[src.key] ?? {};

  // -- features ------------------------------------------------------------------------
  const features: SheetFeature[] = [];
  for (const c of classes) {
    features.push(
      ...gained(c.cls.features, c.level, { type: 'class', id: c.cls.id, name: c.cls.name }),
    );
    if (c.sub)
      features.push(
        ...gained(c.sub.features, c.level, { type: 'subclass', id: c.sub.id, name: c.sub.name }),
      );
    const only = c.sub && c.level >= c.cls.subclassLevel ? onlyFor(c.sub, species) : null;
    if (only) warnings.push({ key: 'sheet.warn.onlyFor', params: { sub: c.sub!.name, who: only } });
    if (!c.sub && c.level >= c.cls.subclassLevel)
      warnings.push({
        key: 'sheet.warn.noSubclass',
        params: { cls: c.cls.name, title: c.cls.subclassTitle },
      });
  }
  // Class and subclass features that offer a choice (Divine Order, Hunter's Prey...) or ask to pick
  // a skill, a damage type, a cantrip... (class-picks.ts): resolved against the character's picks
  // like the species' traits. Nothing chosen: none of the options applies, and it warns.
  const classViews = classFeatureViews(classes, ch.choices, data.subclasses);
  const classPicked = speciesGains(classViews);
  const classView = new Map(classViews.map((v) => [`${v.owner.id}|${v.trait.name}`, v]));
  // (`from: 'class'`: the creation wizard asks for them in its Choices step, not in Species)
  for (const v of classViews)
    if (v.choiceMissing)
      warnings.push({
        key: 'sheet.warn.traitChoiceMissing',
        params: { trait: v.trait.name, from: 'class' },
      });
  for (const trait of classPicked.missing)
    warnings.push({ key: 'sheet.warn.traitPickMissing', params: { trait, from: 'class' } });
  for (const f of features) {
    if (f.source.type !== 'class' && f.source.type !== 'subclass') continue;
    const v = classView.get(`${f.source.id}|${f.name}`);
    if (!v) continue;
    const chosen = [
      ...(v.chosen ? [{ kind: 'option', values: [v.chosen] }] : []),
      ...chosenOf(v, null),
    ];
    if (chosen.length) f.chosen = chosen;
  }
  // Species/variant traits resolved against the character's picks (species-picks.ts): the option
  // of a trait that embeds its own choice (a lineage, a tribe...), the skills / damage type /
  // tools / weapons / cantrip "of your choice", a set of named options (Simic Hybrid, an Eladrin's
  // season, a Duskling's benefit). Nothing picked: none of it applies, and it warns.
  const variant = chosenVariant(species, ch.species?.variant);
  const speciesView = species
    ? speciesTraits(species, variant, ch.choices, traitLevel)
    : ([] as SpeciesTraitView[]);
  const speciesPicked = speciesGains(speciesView);
  const speciesAbilityChoice = speciesAbilityNeeded(speciesView);
  const speciesAbilityPicked = species ? speciesAbility(species.id, ch.choices) : null;
  for (const v of speciesView)
    if (!v.hidden && v.choiceMissing)
      warnings.push({ key: 'sheet.warn.traitChoiceMissing', params: { trait: v.trait.name } });
  for (const trait of speciesPicked.missing)
    warnings.push({ key: 'sheet.warn.traitPickMissing', params: { trait } });
  if (species && speciesAbilityChoice && !speciesAbilityPicked)
    warnings.push({ key: 'sheet.warn.speciesAbilityMissing', params: { trait: species.name } });
  if (species) {
    const shown = (variantName: string | null): SheetFeature[] =>
      speciesView
        .filter((v) => v.variantName === variantName && !v.hidden && v.trait.level <= traitLevel)
        .map((v) => {
          const chosen = chosenOf(v, speciesAbilityPicked);
          return {
            name: v.trait.name,
            level: v.trait.level,
            source: { type: 'species', id: species.id, name: variantName ?? species.name },
            description: v.text,
            ...(chosen.length ? { chosen } : {}),
          };
        });
    features.push(...shown(null));
    if (variant) {
      features.push({
        name: variant.name,
        level: 1,
        source: { type: 'species', id: species.id, name: species.name },
        description: variant.description,
      });
      features.push(...shown(variant.name));
    }
  }
  for (const src of featSources) {
    const f = src.feat;
    // Magic Initiate (Cleric) / Magic Initiate (Wizard): the same feat twice, told apart by its list
    const list = f.repeatable ? featList(src, choiceOf(src)) : null;
    const school = f.repeatable ? choiceOf(src).school : undefined;
    const name =
      list && !f.name.includes('(')
        ? `${f.name} (${list[0].toUpperCase()}${list.slice(1)})`
        : school && !f.name.includes('(')
          ? `${f.name} (${school[0].toUpperCase()}${school.slice(1)})`
          : f.name;
    features.push({
      name,
      level: 1,
      source: { type: 'feat', id: f.id, name },
      description: f.description,
    });
  }
  // chosen class options (invocations, maneuvers, metamagic...) are listed with the class
  const chosenOptions: { opt: ClassOption; classLevel: number; classId: string }[] = [];
  for (const id of ch.choices.options ?? []) {
    const opt = data.options?.get(id);
    const c = opt && classes.find((k) => k.cls.id === opt.classId);
    if (!opt || !c) continue;
    chosenOptions.push({ opt, classLevel: c.level, classId: c.cls.id });
    const sub = opt.subclassId ? data.subclasses.get(opt.subclassId) : undefined;
    features.push({
      name: opt.name,
      level: opt.prerequisites?.level ?? 1,
      source: sub
        ? { type: 'subclass', id: sub.id, name: sub.name }
        : { type: 'class', id: c.cls.id, name: c.cls.name },
      description: opt.description,
    });
  }
  const has = (name: string) => features.some((f) => f.name.toLowerCase() === name.toLowerCase());

  // -- what the text of every trait, feature, option and feat gives -----------------------------
  const traits = traitSources(
    classes,
    species,
    ch.species?.variant ?? null,
    traitLevel,
    chosenOptions,
    featSources,
    speciesView,
    (owner, f) => classView.get(`${owner}|${f.name}`)?.trait ?? f,
  );
  const fx = (t: TraitSource): TraitRules => traitRules(t.text, { situational: t.situational });

  // -- abilities -----------------------------------------------------------------------
  const epicSources = new Set(feats.filter((f) => f.category === 'epic-boon').map((f) => f.id));
  const abilities = {} as Sheet['abilities'];
  for (const a of ABILITIES) {
    const base = ch.abilityScores?.base[a] ?? 10;
    const bonuses: Bonus[] = [];
    const bg = ch.background?.abilityIncreases[a];
    if (bg) bonuses.push({ source: background?.name ?? 'Background', amount: bg });
    let cap = 20;
    for (const inc of ch.choices.abilityIncreases.filter((i) => i.ability === a)) {
      bonuses.push({ source: data.feats.get(inc.source)?.name ?? inc.source, amount: inc.amount });
      if (epicSources.has(inc.source)) cap = 30;
    }
    // capstones: "Your Strength and Constitution scores increase by 4, to a maximum of 25"
    for (const t of traits)
      for (const b of fx(t).abilityBonus)
        if (b.abilities.includes(a)) {
          bonuses.push({ source: t.name, amount: b.amount });
          cap = Math.max(cap, b.max);
        }
    const raised = bonuses.reduce((n, b) => n + b.amount, base);
    const score = Math.min(raised, Math.max(cap, base));
    abilities[a] = { score, modifier: modifier(score), base, bonuses };
  }
  const mod = (a: Ability) => abilities[a].modifier;
  // a modifier the class names and lets the player pick (Hemocraft: Intelligence or Wisdom)
  const keyAbilities = new Map<string, { name: string; ability: Ability; choices: Ability[] }>();
  for (const c of classes) {
    const key = classKeyAbility(c.cls);
    if (key)
      keyAbilities.set(c.cls.id, {
        ...key,
        ability: keyAbilityPick(key, c.spellAbility, (a) => abilities[a].score),
      });
  }

  // -- saves, skills, initiative -------------------------------------------------------
  const saveProf = new Set<Ability>([...(classes[0]?.cls.savingThrows ?? []), ...ch.choices.saves]);
  const savingThrows = {} as Sheet['savingThrows'];
  // Resilient: proficiency in the saving throw of the ability it raised
  for (const inc of ch.choices.abilityIncreases)
    if (inc.source === 'resilient') saveProf.add(inc.ability);
  // Slippery Mind, Disciplined Survivor, Iron Mind...: "proficiency in Wisdom saving throws"
  for (const t of traits) for (const a of fx(t).saves) saveProf.add(a);
  // Aura of Protection: + Charisma modifier (minimum +1) to every saving throw; Dark Augmentation:
  // + Hemocraft modifier (the class's own, class-ability.ts) to Strength, Dexterity and Constitution
  const saveBonuses = new Map<string, { a: Ability; only: Ability[] | null }>();
  for (const t of traits)
    for (const x of fx(t).saveBonus) {
      const a = x.by === 'key' ? keyAbilities.get(t.classId ?? '')?.ability : x.by;
      if (a) saveBonuses.set(`${a}:${x.only?.join() ?? ''}`, { a, only: x.only });
    }
  const saveBonus = (save: Ability) =>
    [...saveBonuses.values()]
      .filter((x) => !x.only || x.only.includes(save))
      .reduce((n, x) => n + Math.max(1, mod(x.a)), 0);
  for (const a of ABILITIES) {
    savingThrows[a] = {
      proficient: saveProf.has(a),
      modifier: mod(a) + (saveProf.has(a) ? pb : 0) + saveBonus(a),
    };
  }
  const traitSkills = traits.flatMap((t) => fx(t).skills);
  const proficient = new Set([
    ...(background?.skills ?? []),
    ...ch.choices.skills,
    ...traitSkills,
    ...speciesPicked.skills,
    ...classPicked.skills,
  ]);
  const expertise = new Set(ch.choices.expertise);
  // Unlight Revelation, Unencumbered Grace: the skill, and Expertise always or if already proficient
  const traitExpertise = traits.flatMap((t) => fx(t).expertise);
  for (const x of traitExpertise) {
    if (x.mode === 'onlyIfProficient') continue; // after every proficiency (below)
    if (x.mode === 'always' || proficient.has(x.skill)) expertise.add(x.skill);
    proficient.add(x.skill);
  }
  // Feats that choose a single skill out of a closed list ("Acrobatics or Athletics", "Insight,
  // Investigation, or Perception"): only the chosen one applies. Keen Mind / Observant upgrade it
  // to Expertise instead when the character is already proficient from elsewhere.
  for (const src of featSources) {
    const picks = featPicks(src.feat);
    const chosen = choiceOf(src).skills ?? [];
    // Skilled: any mix of skills/tools, no closed list and no Expertise upgrade.
    if (picks.skillsOrTools) {
      for (const id of chosen) proficient.add(id);
      continue;
    }
    if (!picks.skills) continue;
    for (const id of chosen.slice(0, picks.skills.count)) {
      if (picks.skills.upgrade && proficient.has(id)) expertise.add(id);
      else proficient.add(id);
    }
  }
  // Lore Mastery: Expertise in those skills only if proficient in them (no proficiency given)
  for (const x of traitExpertise)
    if (x.mode === 'onlyIfProficient' && proficient.has(x.skill)) expertise.add(x.skill);
  const jack = has('Jack of All Trades');
  const skills = Object.entries(SKILL_ABILITY).map(([id, ability]) => {
    const level: Sheet['skills'][number]['proficiency'] = expertise.has(id)
      ? 'expertise'
      : proficient.has(id)
        ? 'full'
        : jack
          ? 'half'
          : 'none';
    const bonus = { none: 0, half: Math.floor(pb / 2), full: pb, expertise: pb * 2 }[level];
    // Thaumaturge / Magician: + Wisdom modifier (minimum +1) to Arcana and Religion / Nature
    const extra = traits
      .flatMap((t) => fx(t).skillBonus)
      .filter((b) => b.skills.includes(id))
      .reduce((n, b) => n + Math.max(1, mod(b.ability)), 0);
    return { id, ability, proficiency: level, modifier: mod(ability) + bonus + extra };
  });
  const perception = skills.find((s) => s.id === 'perception')!.modifier;
  // 2024 Alert: "Initiative Proficiency"
  const alert = feats.some((f) => /initiative proficiency/i.test(f.description));
  const iniPb = alert || traits.some((t) => fx(t).initiative.pb);
  const iniAbilities = new Set(traits.flatMap((t) => fx(t).initiative.abilities));
  // Lore Mastery: "it is either an Intelligence check or a Dexterity check for you (your
  // choice)": the better of them
  const iniBase = Math.max(
    mod('DEX'),
    ...traits.flatMap((t) => fx(t).initiative.instead).map((a) => mod(a)),
  );
  const initiative = iniBase + (iniPb ? pb : 0) + [...iniAbilities].reduce((n, a) => n + mod(a), 0);

  // -- hit points ----------------------------------------------------------------------
  // per level: the die (full at level 1 of the first class) or the method chosen for it
  const hpLevels = hpBreakdown(
    classes,
    (id) => classes.find((c) => c.id === id)?.cls.hitDie,
    mod('CON'),
  );
  let hpMax = hpLevels.reduce((n, r) => n + r.total, 0);
  // Tough (twice the level), Boon of Fortitude (+40): read from the feats' text
  for (const f of feats) hpMax += featRules(f).hpPerLevel * totalLevel + featRules(f).hpFlat;
  // Dwarven Toughness, Draconic Resilience...: "increases by N, and by M whenever you gain a level"
  for (const t of traits) {
    const g = fx(t).hpGrowth;
    if (g) hpMax += g.base + g.per * Math.max(0, t.scope - t.level);
  }
  const hpBonus = hpMax - hpLevels.reduce((n, r) => n + r.total, 0);
  const dice = new Map<number, number>();
  for (const c of classes) dice.set(c.cls.hitDie, (dice.get(c.cls.hitDie) ?? 0) + c.level);

  // -- armor class and speed -------------------------------------------------------------
  // magic armor (Armor +1, Armor of Resistance...) is worn as the base armor the player chose
  const worn = wornGear(ch, data.items);
  for (const name of missingOwnItems(ch.inventory, data.items))
    warnings.push({ key: 'sheet.warn.customItemMissing', params: { name } });
  const armor = worn.armor;
  const shield = worn.shield;
  if (worn.unresolved)
    warnings.push({ key: 'sheet.warn.armorBase', params: { name: worn.unresolved } });
  const magic = worn.armorBonus + Math.max(0, shield - 2);
  const plus = magic ? ` + ${magic}` : '';
  let armorClass: Sheet['armorClass'];
  if (armor && armor.kind !== 'shield' && armor.baseAC !== null) {
    const dex = armor.dexCap === null ? mod('DEX') : Math.min(mod('DEX'), armor.dexCap);
    // Defense (+1 while wearing armor)
    const defense = feats.reduce((n, f) => n + featRules(f).ac, 0);
    armorClass = {
      value: armor.baseAC + worn.armorBonus + dex + shield + defense,
      // heavy armor adds no Dexterity; medium armor caps it
      formula: `${armor.baseAC}${armor.dexCap === 0 ? '' : armor.dexCap === null ? ' + DEX' : ` + DEX (max ${armor.dexCap})`}${plus}${shield ? ' + shield' : ''}${defense ? ` + ${defense}` : ''}`,
    };
  } else {
    // no armor: 10 + DEX, or the best "base Armor Class" a feature gives (Unarmored Defense,
    // Draconic Resilience...), or Mage Armor cast at will (Armor of Shadows)
    const alts = traits.flatMap((t) => fx(t).unarmored);
    const mageArmor = traits.some((t) =>
      featRules(t.text).spells.some((sp) => sp.id === 'mage-armor' && sp.atWill),
    );
    if (mageArmor) alts.push({ base: 13, abilities: ['DEX'], shield: true });
    const tail = `${plus}${shield ? ' + shield' : ''}`;
    armorClass = { value: 10 + mod('DEX') + shield, formula: `10 + DEX${tail}` };
    for (const u of alts) {
      if (!u.shield && shield) continue;
      const value = u.base + u.abilities.reduce((n, x) => n + mod(x), 0) + shield;
      if (value > armorClass.value)
        armorClass = { value, formula: `${u.base} + ${u.abilities.join(' + ')}${tail}` };
    }
  }

  // Mariner: +1 AC (and swim/climb speeds, below) unless in heavy armor or with a shield
  const mariner = feats.map((f) => featRules(f).unlessHeavy).filter((x) => !!x);
  const marinerOn = armor?.kind !== 'heavy' && !shield;
  if (marinerOn)
    for (const m of mariner)
      armorClass = {
        value: armorClass.value + m.ac,
        formula: `${armorClass.formula} + ${m.ac}`,
      };
  // Warforged's Integrated Protection (+1), the Knight's Defender's Blade (+1 in heavy armor)
  for (const t of traits)
    for (const b of fx(t).ac)
      if (!b.heavy || armor?.kind === 'heavy')
        armorClass = {
          value: armorClass.value + b.amount,
          formula: `${armorClass.formula} + ${b.amount}`,
        };

  const speed: Record<string, number> = { ...(species?.speed ?? { walk: 30 }) };
  // "Your Speed increases to 35 feet" (Wood Elf)
  speed['walk'] = Math.max(speed['walk'], ...traits.map((t) => fx(t).speedTo));
  // Fast Movement, Roving: lost in Heavy armor. The Monk's Unarmored Movement grows with the
  // level: its value comes from the class table below, not from the "+10 feet" of its text.
  for (const t of traits)
    for (const b of t.name === 'Unarmored Movement' ? [] : fx(t).armorSpeed)
      if (b.unless === 'heavy' ? armor?.kind !== 'heavy' : !armor && !shield)
        speed['walk'] += b.amount;
  // Speedy (+10), Transmuted Anatomy (+5); a Duskling's Mobility while it's the benefit picked
  speed['walk'] += feats.reduce((n, f) => n + featRules(f).speed, 0);
  for (const v of speciesView)
    if (v.pickedOption)
      speed['walk'] += featRules({ name: v.trait.name, description: v.text }).speed;
  // Aura of Alacrity, Superior Mobility...: "Your Speed increases by 10 feet." (class features
  // only: a species' benefit picked this way already counts above)
  for (const t of traits)
    if (t.kind === 'class' || t.kind === 'subclass') speed['walk'] += fx(t).speed;
  const monk = classes.find((c) => c.cls.id === 'monk');
  if (monk && !armor && !shield) {
    const bonus = parseInt(
      monk.cls.progression.rows[monk.level - 1]?.values['Unarmored Movement'] ?? '',
      10,
    );
    if (bonus) speed['walk'] += bonus;
  }
  if (marinerOn)
    for (const m of mariner)
      for (const k of m.speeds) speed[k] = Math.max(speed[k] ?? 0, speed['walk']);
  // Fly / Swim / Climb Speed ("equal to your Speed" or a number of feet)
  for (const t of traits)
    for (const m of fx(t).speeds) {
      const v = m.value === 'speed' ? speed['walk'] : m.value;
      speed[m.kind] = Math.max(speed[m.kind] ?? 0, v);
    }

  // -- senses --------------------------------------------------------------------------------
  const senses: Sheet['senses'] = [];
  if (species?.darkvision)
    senses.push({ kind: 'darkvision', range: species.darkvision, source: species.name });
  // a trait that extends Darkvision gives its own only to who has none (Umbral Sight, Shadow Arts)
  const extenders = traits.filter((t) => fx(t).darkvisionPlus > 0);
  for (const t of traits)
    for (const x of fx(t).senses) {
      if (x.kind === 'darkvision' && extenders.includes(t)) continue;
      const have = senses.find((y) => y.kind === x.kind);
      if (!have) senses.push({ ...x, source: t.name });
      else if (x.range > have.range) Object.assign(have, { range: x.range, source: t.name });
    }
  for (const t of extenders) {
    const have = senses.find((y) => y.kind === 'darkvision');
    const own = fx(t).senses.find((x) => x.kind === 'darkvision');
    if (have) Object.assign(have, { range: have.range + fx(t).darkvisionPlus, source: t.name });
    else if (own) senses.push({ ...own, source: t.name });
  }
  const darkvision = senses.find((x) => x.kind === 'darkvision')?.range ?? null;

  // -- spellcasting --------------------------------------------------------------------
  // A class casts through its own table, or through its subclass's (Eldritch Knight, Profane Soul...).
  const casters = classes
    .map((c) => ({ ...c, sc: castingOf(c.cls, c.sub) }))
    .filter((c): c is typeof c & { sc: Spellcasting } => !!c.sc);
  // Thaumaturge / Magician: "You know one extra cantrip from the Cleric spell list"
  const withExtra = (n: number | null, classId: string) => {
    const extra = traits
      .filter((t) => t.classId === classId)
      .flatMap((t) => fx(t).extraCantrips)
      .filter((x) => x.list === classId)
      .reduce((k, x) => k + x.count, 0);
    return n === null ? null : n + extra;
  };
  const spellClasses = casters.map((c) => {
    // Profane Soul: "Your chosen Hemocraft ability (Intelligence or Wisdom) is your spellcasting
    // ability" - the class's own pick (class-ability.ts) when the subclass offers the same choice
    const key = keyAbilities.get(c.cls.id)?.ability;
    const chosen = c.spellAbility && c.sc.abilityChoices?.includes(c.spellAbility);
    const keyed = key && c.sc.abilityChoices?.includes(key) ? key : null;
    const ability =
      (chosen ? c.spellAbility : (keyed ?? c.sc.ability)) ?? c.cls.primaryAbility[0] ?? 'INT';
    return {
      classId: c.cls.id,
      ability,
      saveDc: 8 + pb + mod(ability),
      attack: pb + mod(ability),
      cantrips: withExtra(c.sc.cantripsByLevel?.[c.level - 1] ?? null, c.cls.id),
      prepared: c.sc.preparedByLevel?.[c.level - 1] ?? null,
    };
  });
  const slotCasters = casters.filter((c) => c.sc.kind !== 'pact');
  let slots = Array(9).fill(0);
  if (slotCasters.length === 1) {
    const c = slotCasters[0];
    slots = [...(c.sc.slotsByLevel[c.level - 1] ?? slots)];
  } else if (slotCasters.length > 1) {
    // Multiclass Spellcaster: full levels + half (rounded up) + a third (rounded down)
    const casterLevel = slotCasters.reduce((n, c) => {
      const kind = c.sc.kind;
      return (
        n +
        (kind === 'full'
          ? c.level
          : kind === 'half'
            ? Math.ceil(c.level / 2)
            : kind === 'third'
              ? Math.floor(c.level / 3)
              : 0)
      );
    }, 0);
    if (casterLevel > 0) slots = [...MULTICLASS_SLOTS[Math.min(casterLevel, 20) - 1]];
  }
  const pactCasters = casters.filter((c) => c.sc.kind === 'pact');
  let pact: Sheet['spellcasting']['pact'] = null;
  for (const c of pactCasters) {
    const row = c.sc.slotsByLevel[c.level - 1] ?? [];
    const idx = row.findIndex((n) => n > 0);
    // with two Pact Magic sources keep the better one (combining them isn't computed)
    if (idx >= 0 && (!pact || idx + 1 > pact.level)) pact = { slots: row[idx], level: idx + 1 };
  }
  if (pactCasters.length > 1) warnings.push({ key: 'sheet.warn.twoPacts' });

  // -- what the feats give: spells, uses, proficiencies ----------------------------------------
  const granted = featGrants(
    featSources,
    ch,
    abilities,
    pb,
    totalLevel,
    spellClasses[0]?.ability,
    warnings,
  );
  const fromTraits = traitGrants({
    traits,
    species,
    variantName: ch.species?.variant ?? null,
    subclasses: classes.flatMap((c) => (c.sub ? [{ sub: c.sub, level: c.level }] : [])),
    related: data.subclasses,
    ch,
    abilities,
    spellAbility: (classId) => spellClasses.find((x) => x.classId === classId)?.ability,
    pb,
    totalLevel,
    counted: new Set([
      ...COUNTED_FEATURES,
      ...classes.flatMap((c) => c.cls.progression.columns.map((x) => x.toLowerCase())),
    ]),
    speciesAbility: { needed: speciesAbilityChoice, picked: speciesAbilityPicked },
    speciesCantrips: speciesPicked.cantrips,
    replaced: speciesPicked.replaced,
    classCantrips: classViews.flatMap((v) =>
      v.picks
        .filter((p) => p.pick.kind === 'cantrip')
        .flatMap((p) =>
          p.picked.map((id) => ({
            trait: v.trait.name,
            id,
            owner: v.owner,
            // a spell, not a cantrip (Magical Discoveries, Mental Discipline); its free cast
            ...(p.pick.spellLevels
              ? {
                  spell: true,
                  free: /cast the chosen spell once without expending a spell slot/i.test(
                    v.text ?? '',
                  ),
                }
              : {}),
          })),
        ),
    ),
  });
  granted.spells.push(...fromTraits.spells);
  granted.uses.push(...fromTraits.uses);
  granted.missing.push(...fromTraits.missing);
  const restPicks = [...speciesPicked.rest, ...classPicked.rest, ...granted.restPicks];
  const resistances = [
    ...new Set([
      ...granted.resistances,
      ...traits.flatMap((t) => fx(t).resistances),
      ...fromTraits.resistances,
      ...speciesPicked.resistances,
      ...classPicked.resistances,
      ...ancestryResistance(species, variant),
    ]),
  ];
  const traitTools = traits.flatMap((t) => fx(t).tools);

  // -- proficiencies (needed by Weapon Mastery below, as well as the sheet itself) -------------
  const profs = proficiencies(
    ch,
    classes.map((c) => c.cls),
    background,
    [...granted.tools, ...traitTools, ...speciesPicked.tools, ...classPicked.tools],
    [
      ...featSources.flatMap((x) => featRules(x.feat).weapons),
      ...speciesPicked.weapons,
      ...classPicked.weapons,
      ...traits.flatMap((t) => fx(t).weapons),
    ],
    feats,
    traits.flatMap((t) => fx(t).armor),
  );

  // -- fighting styles and class numbers that go into the attacks ------------------------------
  const combat = combatOf(
    classes,
    traits.map((t) => ({ t, r: fx(t) })),
    abilities,
    chosenOptions,
    profs.weapons,
    data.items,
    ch.choices.weaponMasteries ?? [],
    {
      features,
      pb,
      spellDc: (classId) => spellClasses.find((x) => x.classId === classId)?.saveDc ?? null,
      keyAbility: (classId) => keyAbilities.get(classId)?.ability,
      feats: feats.map((f) => {
        const inc = ch.choices.abilityIncreases.find((i) => i.source === f.id);
        return {
          name: f.name,
          description: f.description,
          ...(inc ? { increased: inc.ability } : {}),
        };
      }),
      totalLevel,
      chosen: (owner, feature) =>
        ch.choices.traitChoices?.[featureChoiceKey(owner, feature)] ?? null,
      spells: new Set([...(ch.choices.spells ?? []), ...granted.spells.map((x) => x.id)]),
      monkWeapons: classPicked.monkWeapons,
    },
  );
  if (combat.masterySlots > 0 && combat.masteryChosen.length < combat.masterySlots)
    warnings.push({ key: 'sheet.warn.weaponMastery' });

  // -- states switched on in play (Rage, Wild Shape, Hex...): what they change ----------------
  combat.states = activeStatesOf({
    features,
    classes: classes.map((c) => ({ id: c.cls.id, level: c.level })),
    spells: new Set([...(ch.choices.spells ?? []), ...granted.spells.map((x) => x.id)]),
    active: ch.state.active,
    wildShape: ch.state.wildShape,
    conditions: ch.state.conditions ?? [],
    heavyArmor: armor?.kind === 'heavy',
    armor: !!armor && armor.kind !== 'shield',
    shield: shield > 0,
  });
  tagNotes(combat.notes);
  tagNotes(combat.stats);
  // Rage: "You have Resistance to Bludgeoning, Piercing, and Slashing damage"
  const rageImmunities: string[] = [];
  const rageConditions: string[] = [];
  if (stateOn(combat.states, 'rage')) {
    for (const r of RAGE_RESISTANCES) if (!resistances.includes(r)) resistances.push(r);
    // subclass features that hold "while your Rage is active" (Otherworldly Anguish: Resistance to
    // Cold and Necrotic; Mindless Rage: Immunity to the Charmed and Frightened conditions)
    for (const f of features)
      for (const sentence of (f.description ?? '').replace(/\*+/g, '').split(/(?<=[.!?])\s+/))
        if (/^(?:You|you)\b[^.]*\bwhile your Rage is active\.?$/.test(sentence.trim())) {
          const r = traitRulesOfText(sentence.replace(/,? while your Rage is active/i, ''), {
            inState: true,
          });
          for (const t of r.resistances) if (!resistances.includes(t)) resistances.push(t);
          rageImmunities.push(...r.immunities);
          rageConditions.push(...r.conditionImmunities);
        }
  }
  // Innate Sorcery: "The spell save DC of your Sorcerer spells increases by 1"
  if (stateOn(combat.states, 'innateSorcery'))
    for (const sc of spellClasses) if (sc.classId === 'sorcerer') sc.saveDc += 1;
  // Bladesong: "a bonus to your AC equal to your Intelligence modifier (minimum of +1), and your
  // Speed increases by 10 feet"
  if (stateOn(combat.states, 'bladesong')) {
    const bonus = Math.max(1, mod('INT'));
    armorClass = { value: armorClass.value + bonus, formula: `${armorClass.formula} + INT` };
    speed['walk'] += 10;
  }
  // forms whose features only hold while they're on (Stormborn, Superior Dread...): their speeds,
  // resistances and immunities, read from the text as if unconditional
  const formImmunities: string[] = [...rageImmunities];
  const formConditions: string[] = [...rageConditions];
  for (const def of ACTIVE_STATES)
    if (def.forms && stateOn(combat.states, def.id))
      for (const f of features)
        if (def.forms.includes(f.name) && f.source.id === def.feature?.sub) {
          const r = traitRulesOfText(f.description, { inState: true });
          for (const x of r.speeds) {
            const v = x.value === 'speed' ? speed['walk'] : x.value;
            speed[x.kind] = Math.max(speed[x.kind] ?? 0, v);
          }
          for (const t of r.resistances) if (!resistances.includes(t)) resistances.push(t);
          formImmunities.push(...r.immunities);
          formConditions.push(...r.conditionImmunities);
        }

  // -- class resources -----------------------------------------------------------------
  const resources = classes.flatMap((c) =>
    c.cls.progression.columns
      .filter((col) => !SPELL_COLUMNS.test(col))
      .map((col) => ({
        classId: c.cls.id,
        name: col,
        value: c.cls.progression.rows[c.level - 1]?.values[col] ?? '',
      }))
      .filter((r) => r.value && r.value !== '-'),
  );

  return {
    name: ch.name,
    totalLevel,
    proficiencyBonus: pb,
    classes: classes.map((c) => ({
      id: c.cls.id,
      name: c.cls.name,
      level: c.level,
      subclass: c.sub?.name ?? null,
      subclassId: c.sub?.id ?? null,
      ...(keyAbilities.has(c.cls.id) ? { keyAbility: keyAbilities.get(c.cls.id) } : {}),
    })),
    species: species?.name ?? null,
    background: background?.name ?? null,
    backgroundHomebrew: background?.custom
      ? background.dmApproved
        ? 'approved'
        : 'pending'
      : null,
    abilities,
    savingThrows,
    skills,
    passivePerception: 10 + perception,
    initiative,
    hitPoints: {
      max: hpMax,
      current: ch.state.hpCurrent ?? hpMax,
      temp: ch.state.hpTemp,
      hitDice: [...dice.entries()].map(([die, count]) => ({ die, count })),
      levels: hpLevels,
      bonus: hpBonus,
    },
    armorClass,
    speed,
    darkvision,
    senses: senses.filter((x) => x.kind !== 'darkvision'),
    size: ch.size ? [ch.size] : (species?.size ?? []),
    spellcasting: { classes: spellClasses, slots, pact },
    proficiencies: profs,
    // Common, the chosen ones, and those a feature teaches (Druid's Druidic, Rogue's Thieves' Cant)
    languages: [
      ...new Set([
        'Common',
        ...ch.choices.languages,
        ...FEATURE_LANGUAGES.filter((l) => features.some((f) => f.name === l)),
        ...traits.flatMap((t) => fx(t).languages),
        ...granted.languages(ch.choices.languages),
      ]),
    ],
    resources,
    features,
    featSpells: granted.spells,
    featUses: granted.uses,
    resistances,
    ...immunitiesOf([
      ...traits.map((t) => fx(t)),
      { immunities: formImmunities, conditionImmunities: formConditions } as TraitRules,
    ]),
    ...featureChoicesOf(classViews),
    combat,
    featMissing: granted.missing,
    ...(restPicks.length ? { restPicks } : {}),
    warnings,
  };
}

/** The class/subclass features with something to choose, for the sheet's selectors. */
function featureChoicesOf(views: FeatureChoiceView[]): Pick<Sheet, 'featureChoices'> {
  const out = views
    .filter((v) => v.split || v.picks.length)
    .map((v) => ({
      key: v.key,
      feature: v.trait.name,
      sourceId: v.owner.id,
      ...(v.split ? { options: v.split.options.map((o) => ({ name: o.name, text: o.text })) } : {}),
      chosen: v.chosen,
      ...(v.optionRest ? { optionRest: v.optionRest } : {}),
      picks: v.picks,
    }));
  return out.length ? { featureChoices: out } : {};
}

/**
 * Dragonborn: "You have Resistance to the damage type determined by your Draconic Ancestry trait",
 * the type being in the chosen ancestry ("**Damage Type:** Acid").
 */
function ancestryResistance(
  species: Species | undefined,
  variant: SpeciesVariant | undefined,
): string[] {
  const type = variant && /\*\*Damage Type:\*\*\s*([A-Z][a-z]+)/.exec(variant.description)?.[1];
  const says = species?.traits.some((t) =>
    /You have Resistance to the damage type determined by your [\w ]*Ancestry/i.test(t.description),
  );
  return type && says ? [type] : [];
}

/** The feat another one continues ("the spellcasting ability chosen when you gained the X feat"). */
function chainedFeat(feat: Feat, sources: FeatSource[]): FeatSource | undefined {
  const m =
    /spellcasting ability (?:is the one )?(?:you )?chose[n]? (?:when you gained|for) (?:the |your )?([A-Z][\w'’ -]+?) feat/i.exec(
      feat.description ?? '',
    );
  if (!m) return undefined;
  const name = m[1].trim().toLowerCase();
  return sources.find((o) => o.feat !== feat && o.feat.name.toLowerCase() === name);
}

/** Damage types and conditions the character is immune to (absent: none). */
function immunitiesOf(rules: TraitRules[]): Pick<Sheet, 'immunities' | 'conditionImmunities'> {
  const damage = [...new Set(rules.flatMap((r) => r.immunities))];
  const conditions = [...new Set(rules.flatMap((r) => r.conditionImmunities))];
  return {
    ...(damage.length ? { immunities: damage } : {}),
    ...(conditions.length ? { conditionImmunities: conditions } : {}),
  };
}

/** Uses the Artificer's own panels count (core/artificer): the counter read from the text shares them. */
const PANEL_KEYS: Record<string, string> = {
  'drain-magic-item': 'artificer:drain-magic-item',
  'transmute-magic-item': 'artificer:transmute-magic-item',
  'eldritch-cannon': 'artificer:eldritch-cannon',
};

/** Languages that come with a class feature of the same name. */
const FEATURE_LANGUAGES = ['Druidic', "Thieves' Cant"];

/** "Choose one kind of Gaming Set", "one type of Artisan's Tools of your choice"... */
export const TOOL_CHOICE = /choose|of your choice/i;

/**
 * Armor, weapons and tools: all of the starting class, what each later class grants when
 * multiclassing, the background's tool, and the tools picked where a choice was offered.
 */
function proficiencies(
  ch: Character,
  classes: DndClass[],
  background: Background | undefined,
  featTools: string[] = [],
  featWeapons: string[] = [],
  feats: Feat[] = [],
  /** Armor training from class/subclass/species features ("training with Heavy armor"). */
  traitArmor: string[] = [],
): Sheet['proficiencies'] {
  const [first, ...rest] = classes;
  const armor = [...(first?.proficiencies.armor ?? [])];
  const weapons = [...(first?.proficiencies.weapons ?? [])];
  const tools = [
    ...(first?.proficiencies.tools ?? []),
    ...(background?.tools ? [background.tools] : []),
  ].filter((t) => !TOOL_CHOICE.test(t));
  for (const cls of rest) {
    const g = multiclassGains(cls);
    armor.push(...g.armor);
    weapons.push(...g.weapons);
    tools.push(...g.tools);
  }
  tools.push(...ch.choices.toolChoices.flatMap((c) => c.tools), ...featTools);
  weapons.push(...featWeapons);
  armor.push(...traitArmor);
  // Lightly / Moderately / Heavily Armored, Martial Weapon Training, Chef, Poisoner
  for (const f of feats) {
    const t = f.description ?? '';
    for (const m of t.matchAll(/training with (Light|Medium|Heavy) armor( and Shields)?/gi)) {
      armor.push(`${m[1]} armor`);
      if (m[2]) armor.push('Shields');
    }
    if (/proficiency with Martial weapons/i.test(t)) weapons.push('Martial weapons');
    for (const tool of ["Cook's Utensils", "Poisoner's Kit"])
      if (new RegExp(`proficiency with ${tool}`, 'i').test(t)) tools.push(tool);
  }
  const unique = (xs: string[]) => [...new Map(xs.map((x) => [x.toLowerCase(), x])).values()];
  return {
    armor: unique(armor.flatMap(armorName)),
    weapons: unique(weapons.map(weaponName)),
    tools: unique(tools),
  };
}

/** Class tables write "Light", "Medium armor", "All armor"; the multiclass text "Light armor". */
function armorName(raw: string): string[] {
  const s = raw.trim();
  if (/^all armor/i.test(s)) return ['Light armor', 'Medium armor', 'Heavy armor'];
  const kind = s.match(/^(light|medium|heavy)\b/i)?.[1];
  if (kind) return [`${kind[0].toUpperCase()}${kind.slice(1).toLowerCase()} armor`];
  if (/^shields?$/i.test(s)) return ['Shields'];
  return [s];
}

/** "Simple" / "Martial" (from "Simple and Martial weapons") → "Simple weapons" / "Martial weapons". */
function weaponName(raw: string): string {
  const s = raw.trim();
  const kind = s.match(/^(all )?(simple|martial)( weapons)?$/i)?.[2];
  return kind ? `${kind[0].toUpperCase()}${kind.slice(1).toLowerCase()} weapons` : s;
}

/** The class's own spellcasting, or else its subclass's (only once the subclass is chosen). */
export function castingOf(cls: DndClass, sub: Subclass | undefined): Spellcasting | null {
  return cls.spellcasting ?? sub?.spellcasting ?? null;
}

/**
 * The spell lists of the character's casting classes: the class's own, or the one its subclass
 * uses (Eldritch Knight → wizard). "A spell on your class's spell list" for the feats; no
 * casting class → []. Read by the screens that offer those picks (shared/feat-choices.ts).
 */
export function casterSpellLists(ch: Character, data: RulesData): string[] {
  const out: string[] = [];
  for (const c of ch.classes) {
    const cls = data.classes.get(c.id);
    if (!cls) continue;
    const sub = c.subclassId ? data.subclasses.get(c.subclassId) : undefined;
    const sc = castingOf(cls, sub);
    if (sc) out.push(sc.spellList ?? cls.id);
  }
  return [...new Set(out)];
}

function gained(list: Feature[], level: number, source: SheetFeature['source']): SheetFeature[] {
  return list
    .filter((f) => f.level <= level)
    .map((f) => ({ name: f.name, level: f.level, source, description: f.description }));
}

// -- feats ----------------------------------------------------------------------------------------

const SLOTLESS_FREE = /without (?:expending )?a spell slot/i;

/**
 * Everything the feats give besides their text: the spells (and the casting ability, DC and
 * attack of each), the counters of free casts and of "PB times per rest" benefits, the tools,
 * languages and damage resistances the player picked, and the choices not made yet.
 */
function featGrants(
  sources: FeatSource[],
  ch: Character,
  abilities: Sheet['abilities'],
  pb: number,
  totalLevel: number,
  casterAbility: Ability | undefined,
  warnings: SheetWarning[] = [],
) {
  const spells: SheetFeatSpell[] = [];
  const uses: SheetFeatUse[] = [];
  const tools: string[] = [];
  const langs: string[] = [];
  const resistances: string[] = [];
  const restPicks: NonNullable<Sheet['restPicks']> = [];
  const missing: Sheet['featMissing'] = [];
  let draconic = false;
  const pickedLang: string[] = [];

  // INT, WIS or CHA: the best one when the player hasn't chosen yet
  const best = (['INT', 'WIS', 'CHA'] as Ability[]).reduce((a, b) =>
    abilities[b].modifier > abilities[a].modifier ? b : a,
  );

  for (const src of sources) {
    const feat = src.feat;
    const rules = featRules(feat);
    const picks = featPicks(feat);
    const choice = ch.choices.featChoices?.[src.key] ?? {};
    const need = (what: Sheet['featMissing'][number]['what']) =>
      missing.push({ feat: feat.name, key: src.key, what });

    // spellcasting ability
    const rule = abilityRule(feat);
    let ability: Ability = best;
    let chosen = true;
    if (rule.mode === 'fixed') ability = rule.ability;
    else if (rule.mode === 'increased')
      ability = ch.choices.abilityIncreases.find((i) => i.source === feat.id)?.ability ?? best;
    else if (rule.mode === 'choice') {
      if (choice.ability) ability = choice.ability;
      else chosen = false;
    } else if (rule.mode === 'class') {
      // the class's spellcasting ability; no spellcasting class: nothing to cast with
      if (casterAbility) ability = casterAbility;
      else chosen = false;
    } else {
      // "the one chosen for the Faithful Companion benefit of your Familiar Friend feat"
      const other = sources.find((o) => o !== src && ch.choices.featChoices?.[o.key]?.ability);
      // a feat that continues another: "the spellcasting ability chosen when you gained the
      // Divinely Favored feat", "... you chose for the Scion of the Outer Planes feat"
      const parent = chainedFeat(feat, sources);
      const parentAbility = parent && ch.choices.featChoices?.[parent.key]?.ability;
      if (parentAbility) ability = parentAbility;
      else if (choice.ability) ability = choice.ability;
      else if (other) ability = ch.choices.featChoices![other.key].ability!;
      else if (rules.spells.length) {
        // the text doesn't say: the highest of INT, WIS and CHA; on a tie the player picks
        const top = Math.max(
          ...(['INT', 'WIS', 'CHA'] as Ability[]).map((a) => abilities[a].modifier),
        );
        const tied = (['INT', 'WIS', 'CHA'] as Ability[]).filter(
          (a) => abilities[a].modifier === top,
        );
        if (tied.length > 1) {
          chosen = false;
          need('ability');
        }
      }
    }
    // "Increase the ability score of the spellcasting ability chosen when you gained the X feat"
    const chain = chainedFeat(feat, sources);
    const chainAbility = chain && ch.choices.featChoices?.[chain.key]?.ability;
    if (
      chainAbility &&
      /Increase the ability score of the spellcasting ability chosen/i.test(feat.description)
    ) {
      const raised = ch.choices.abilityIncreases.find((i) => i.source === feat.id)?.ability;
      if (raised && raised !== chainAbility)
        warnings.push({
          key: 'sheet.warn.chainedAbility',
          params: { feat: feat.name, ability: chainAbility, parent: chain.feat.name },
        });
    }
    const dc = 8 + pb + abilities[ability].modifier;
    const attack = pb + abilities[ability].modifier;
    const key = (what: string) => `feat:${src.key}:${what}`;

    const addSpell = (g: {
      id: string;
      name: string;
      cantrip: boolean | null;
      free: boolean;
      slots: boolean;
      atWill?: boolean;
      freeUses?: 1 | 'mod' | 'pb';
      /** What it costs without a slot from a pool (Death Points, Psionic Energy Dice). */
      poolCost?: SpellPoolCost;
      /** Only as a ritual. */
      ritual?: boolean;
      /** When the free cast comes back (default: Long Rest). */
      rest?: 'long' | 'short-or-long';
    }) => {
      const freeKey = g.poolCost ? poolKey(g.poolCost.pool) : g.free ? key(g.id) : null;
      spells.push({
        id: g.id,
        name: g.name,
        cantrip: g.cantrip,
        feat: { id: feat.id, name: feat.name },
        sourceKey: src.key,
        ability,
        abilityChosen: chosen,
        saveDc: dc,
        attack,
        freeKey,
        slots: g.slots,
        atWill: g.atWill,
        ...(g.poolCost ? { poolCost: g.poolCost } : {}),
        ...(g.ritual ? { ritual: true } : {}),
      });
      // a free cast has its own counter; a Death Points cast uses the pool's (its counter comes from
      // Death Knight Initiate's text, in the uses loop below)
      if (g.free)
        uses.push({
          key: key(g.id),
          label: g.name,
          labelKey: null,
          feat: feat.name,
          kind: 'spell',
          max:
            g.freeUses === 'mod'
              ? Math.max(1, abilities[ability].modifier)
              : g.freeUses === 'pb'
                ? pb
                : 1,
          rest: g.rest ?? 'long',
        });
    };

    // the spells the text names
    for (const g of rules.spells) if (g.minLevel <= totalLevel) addSpell(g);

    // the spells the player picked
    const list = featList(src, choice);
    const text = feat.description ?? '';
    if (picks.list && !list) need('list');
    if (picks.cantrips) {
      const got = (choice.cantrips ?? []).slice(0, picks.cantrips.count);
      if (got.length < picks.cantrips.count) need('cantrips');
      for (const id of got)
        addSpell({ id, name: nameOf(id), cantrip: true, free: false, slots: false });
    }
    // a leveled spell the player picked, cast with slots and, per its rule, without one
    const pickSpell = (
      id: string,
      slot: { slotless?: 'at-will' | 'long' | 'short-or-long'; maxLevel?: number },
    ) => {
      // Magic Initiate / Fey Touched (no rule given): once per Long Rest when the text says so
      const slotless =
        slot.slotless ?? (SLOTLESS_FREE.test(text) && /Long Rest/i.test(text) ? 'long' : undefined);
      addSpell({
        id,
        name: nameOf(id),
        // "a level 7 or lower spell" can be any level: the compendium says which
        cantrip: slot.maxLevel !== undefined ? null : false,
        free: slotless === 'long' || slotless === 'short-or-long',
        atWill: slotless === 'at-will',
        slots: true,
        rest: slotless === 'short-or-long' ? 'short-or-long' : 'long',
      });
    };
    if (picks.school && !choice.school) need('school');
    // a spell cast with the class's ability needs a spellcasting class to have one
    const castable = rule.mode !== 'class' || chosen;
    if (picks.spell) {
      if (!choice.spell) need('spell');
      else if (castable) pickSpell(choice.spell, picks.spell);
    }
    if (picks.signature) {
      if (!choice.signature) need('signature');
      else if (castable) pickSpell(choice.signature, picks.signature);
    }
    if (rule.mode === 'class') {
      if (!chosen) need('caster');
    } else if (!chosen && (rules.spells.length || picks.cantrips || picks.spell)) need('ability');

    // uses: Luck Points, "PB times per Long Rest", "once per Long Rest"
    const several = rules.uses.length > 1;
    for (const u of rules.uses) {
      // a pool shared by every feat that gives it (Death Points): one counter, not one per feat
      const k = u.pool ? `feat:pool:${u.pool}` : key(slugOf(u.label));
      if (uses.some((x) => x.key === k)) continue;
      uses.push({
        key: k,
        label: u.pool ? u.label : several ? `${feat.name}: ${u.label}` : feat.name,
        labelKey: u.pool
          ? FEAT_POOL_LABEL_KEY[u.pool]
          : feat.id === 'lucky'
            ? 'play.res.luckPoints'
            : null,
        feat: feat.name,
        kind: 'use',
        max:
          u.max === 'pb'
            ? pb
            : typeof u.max === 'string'
              ? Math.max(1, abilities[u.max].modifier)
              : u.max,
        rest: u.rest,
      });
    }

    // proficiencies and the rest of the picks
    const wantSkills = (picks.skills?.count ?? 0) + (picks.skillsOrTools ?? 0);
    const gotSkills =
      (choice.skills ?? []).length + (picks.skillsOrTools ? (choice.tools ?? []).length : 0);
    const wantTools = picks.tools?.count ?? 0;
    const gotTools = picks.tools ? (choice.tools ?? []).length : 0;
    if (gotSkills < wantSkills || gotTools < wantTools) need('proficiencies');
    tools.push(...(choice.tools ?? []));
    if (picks.language) {
      draconic = true;
      pickedLang.push(...(choice.languages ?? []));
    }
    langs.push(...rules.languages);
    if (picks.resistance) {
      // "X or Y" is a choice: only what was picked counts; fewer than asked shows the pick pending
      const got = pickedResistances(choice, picks.resistance);
      if (got.length < picks.resistance.count) need('resistance');
      resistances.push(...got);
      // a text that lets the player change them at a Long Rest: offered in the rest dialog
      if (resistanceChangesOnRest(text))
        restPicks.push({
          key: featResistKey(src.key),
          trait: feat.name,
          rest: 'long',
          resist: { ...picks.resistance, picked: got },
        });
    }
    resistances.push(...rules.resistances);
  }

  return {
    spells,
    uses,
    tools,
    resistances,
    restPicks,
    missing,
    /**
     * The languages the feats teach: Thieves' Cant (Harper Agent), and Draconic (Cult of the
     * Dragon Initiate) or, when the character already knows it, the language the player picked.
     */
    languages: (known: string[]): string[] => {
      const out = langs.filter((l) => !known.includes(l) || l === "Thieves' Cant");
      if (draconic) out.push(...(known.includes('Draconic') ? pickedLang : ['Draconic']));
      return out;
    },
  };
}

const slugOf = (s: string) =>
  s
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');

/** "minor-illusion" -> "Minor Illusion" (the compendium's own name replaces it on screen). */
function nameOf(id: string): string {
  return id.replace(/-/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase());
}

// -- traits: species, class, subclass, options and feats read for what their text gives ----------

/** A piece of text that can give something: a trait, a feature, a chosen option, a feat. */
interface TraitSource {
  kind: 'class' | 'subclass' | 'species' | 'option' | 'feat';
  name: string;
  text: RuleText;
  /** Level it is gained at (class level for class features; 1 for species). */
  level: number;
  /** Levels the character has in what grants it (class level, or the total level). */
  scope: number;
  classId?: string;
  /** Id of the subclass a 'subclass' feature belongs to. */
  subId?: string;
  /** Only holds in a situation (Rage, Wild Shape, a form): resistances and senses are not applied. */
  situational: boolean;
}

const SITUATIONAL = /\bRage\b|Wild Shape|Starry Form|transform/i;

/**
 * The chosen lineage/legacy/ancestry of a species, by name — never a "variant" that's only the
 * same species reprinted in another book (those aren't a player choice and must never be applied).
 */
export function chosenVariant(
  species: Species | undefined,
  variantName: string | null | undefined,
): SpeciesVariant | undefined {
  return species?.variants.find((v) => v.name === variantName && !v.reprint);
}

/** "**Level 3:** Ray of Sickness" lines of a species variant (lineage, legacy, ancestry). */
export function variantLines(text: string): { level: number; text: string }[] {
  return [...text.matchAll(/\*\*Level (\d+):\*\*\s*(.+)/g)].map((m) => ({
    level: Number(m[1]),
    text: m[2].trim(),
  }));
}

function traitSources(
  classes: { cls: DndClass; sub?: Subclass; level: number }[],
  species: Species | undefined,
  variantName: string | null,
  totalLevel: number,
  options: { opt: ClassOption; classLevel: number; classId: string }[],
  feats: FeatSource[],
  speciesView: SpeciesTraitView[],
  /** A class/subclass feature with only its chosen option's text (class-picks.ts). */
  resolve: (owner: string, f: Feature) => Feature = (_o, f) => f,
): TraitSource[] {
  const out: TraitSource[] = [];
  for (const c of classes) {
    for (const f of c.cls.features)
      if (f.level <= c.level)
        out.push({
          kind: 'class',
          name: f.name,
          text: resolve(c.cls.id, f),
          level: f.level,
          scope: c.level,
          classId: c.cls.id,
          situational: SITUATIONAL.test(f.description),
        });
    for (const f of c.sub?.features ?? [])
      if (f.level <= c.level)
        out.push({
          kind: 'subclass',
          name: f.name,
          text: resolve(c.sub!.id, f),
          level: f.level,
          scope: c.level,
          classId: c.cls.id,
          subId: c.sub!.id,
          situational: SITUATIONAL.test(f.description),
        });
  }
  const specie = (name: string, text: RuleText) =>
    out.push({ kind: 'species', name, text, level: 1, scope: totalLevel, situational: false });
  // a species trait as resolved against the character's picks (unchanged when it has none)
  const resolved = (v: SpeciesTraitView): RuleText =>
    v.text === v.trait.description ? v.trait : { name: v.trait.name, description: v.text };
  for (const v of speciesView) if (!v.variantName && !v.hidden) specie(v.trait.name, resolved(v));
  const variant = chosenVariant(species, variantName);
  if (variant) {
    const lines = variantLines(variant.description);
    if (lines.length) {
      for (const l of lines)
        if (l.level === 1) specie(variant.name, { name: variant.name, description: l.text });
    } else specie(variant.name, { name: variant.name, description: variant.description });
    for (const v of speciesView) if (v.variantName && !v.hidden) specie(v.trait.name, resolved(v));
  }
  for (const o of options)
    out.push({
      kind: 'option',
      name: o.opt.name,
      text: o.opt,
      level: o.opt.prerequisites?.level ?? 1,
      scope: o.classLevel,
      classId: o.classId,
      situational: false,
    });
  for (const f of feats)
    out.push({
      kind: 'feat',
      name: f.feat.name,
      text: f.feat,
      level: 1,
      scope: totalLevel,
      situational: false,
    });
  return out;
}

/** Spells, uses and resistances that species, classes, subclasses and options give. */
function traitGrants(a: {
  traits: TraitSource[];
  species: Species | undefined;
  variantName: string | null;
  subclasses: { sub: Subclass; level: number }[];
  /** The compendium's subclasses: a feature may choose another class's (Vestige Spells). */
  related?: ReadonlyMap<string, Subclass>;
  ch: Character;
  abilities: Sheet['abilities'];
  spellAbility: (classId: string) => Ability | undefined;
  pb: number;
  totalLevel: number;
  /** Lower-case names of the class features that already have a counter. */
  counted: Set<string>;
  /** The species' spellcasting ability: whether its traits ask for one, and the player's pick. */
  speciesAbility: { needed: boolean; picked: Ability | null };
  /** Cantrips picked inside species traits ("one cantrip of your choice from..."). */
  speciesCantrips: { trait: string; id: string; own: Ability | null }[];
  /** Spells of a trait another pick takes the place of (Khoravar's Friends). */
  replaced: string[];
  /** Cantrips picked inside class/subclass features (Acolyte of Nature's druid cantrip). */
  classCantrips?: {
    trait: string;
    id: string;
    /** A leveled spell (always prepared), not a cantrip; free: once without a slot per Long Rest. */
    spell?: boolean;
    free?: boolean;
    owner: { type: 'class' | 'subclass'; id: string; classId: string };
  }[];
}) {
  const spells: SheetFeatSpell[] = [];
  const uses: SheetFeatUse[] = [];
  const resistances: string[] = [];
  const missing: Sheet['featMissing'] = [];
  const mod = (x: Ability) => a.abilities[x].modifier;
  const best = (['INT', 'WIS', 'CHA'] as Ability[]).reduce((x, y) => (mod(y) > mod(x) ? y : x));

  // species: one spellcasting ability for the lineage / legacy / ancestry, chosen by the player
  const speciesRules = (a.species?.traits ?? []).map((t) => featRules(t));
  const speciesChoice = a.speciesAbility.needed;
  const speciesPicked = a.speciesAbility.picked;
  const speciesFixed = speciesRules.find((r) => r.ability.mode === 'fixed')?.ability;

  const add = (
    t: { kind: TraitSource['kind']; name: string; id: string; classId?: string },
    g: FeatSpellGrant,
    over: { always?: boolean; own?: Ability | null } = {},
  ) => {
    let ability: Ability = best;
    let chosen = true;
    if (g.castWith) ability = g.castWith;
    else if (over.own) ability = over.own;
    else if (t.kind === 'species') {
      if (speciesPicked) ability = speciesPicked;
      else if (speciesChoice) chosen = false;
      else if (speciesFixed && speciesFixed.mode === 'fixed') ability = speciesFixed.ability;
    } else {
      const c = t.classId ? a.spellAbility(t.classId) : undefined;
      if (c) ability = c;
    }
    const free = g.free;
    const key = `trait:${t.kind}:${t.id}:${g.id}`;
    spells.push({
      id: g.id,
      name: g.name,
      cantrip: g.cantrip,
      feat: { id: t.id, name: t.name },
      sourceKey: `${t.kind}:${t.id}`,
      origin: t.kind === 'feat' ? 'feat' : t.kind,
      always: over.always ?? (g.cantrip === false && !g.free && !g.atWill),
      atWill: g.atWill,
      ability,
      abilityChosen: chosen,
      saveDc: 8 + a.pb + mod(ability),
      attack: a.pb + mod(ability),
      freeKey: free ? key : null,
      slots: g.slots,
      ...(g.ritual ? { ritual: true } : {}),
      ...(t.classId && (t.kind === 'class' || t.kind === 'subclass') ? { classId: t.classId } : {}),
    });
    if (free)
      uses.push({
        key,
        label: g.name,
        labelKey: null,
        feat: t.name,
        kind: 'spell',
        max:
          g.freeUses === 'pb'
            ? a.pb
            : g.freeUses === 'mod'
              ? Math.max(1, mod(g.freeAbility ?? ability))
              : 1,
        rest: g.freeRest ?? 'long',
      });
  };

  for (const t of a.traits) {
    if (t.kind === 'feat') continue;
    const rules = featRules(t.text);
    const id = slugOf(t.name);
    const own = rules.ability.mode === 'fixed' ? rules.ability.ability : null;
    for (const g of rules.spells)
      if (g.minLevel <= a.totalLevel && !(t.kind === 'species' && a.replaced.includes(g.id)))
        add({ ...t, id }, g, { own });
    // class counters come from the class table / play-state; the rest of the class features are
    // read like any other ("once you use this feature you can't do so again until a Long Rest")
    if (t.kind === 'class' && a.counted.has(t.name.toLowerCase())) continue;
    if (t.kind === 'subclass' && poolFor(t.subId, t.name)) continue; // a pool of dice (rules/pools.ts)
    const several = rules.uses.length > 1;
    // its one use is the free cast already counted (Fool's Insight: Detect Thoughts CHA times)
    const freeCast = rules.spells.some((g) => g.free && g.minLevel <= a.totalLevel);
    for (const u of several || !freeCast ? rules.uses : []) {
      const ability = typeof u.max === 'string' && u.max !== 'pb' ? u.max : null;
      uses.push({
        // the Artificer's panels keep these uses under keys of their own: same counter
        key: PANEL_KEYS[slugOf(u.label)] ?? `trait:${t.kind}:${id}:${slugOf(u.label)}`,
        label: several ? `${t.name}: ${u.label}` : t.name,
        labelKey: null,
        feat: t.name,
        kind: 'use',
        max: u.max === 'pb' ? a.pb : ability ? Math.max(1, mod(ability)) : (u.max as number),
        rest: u.rest,
        ...(u.recharge ? { recharge: u.recharge } : {}),
      });
    }
  }
  // a later feature that changes when another one's uses come back: "You regain all expended uses
  // of your Warding Flare when you finish a Short or Long Rest" (Improved Warding Flare)
  for (const t of a.traits) {
    const m =
      /You regain all expended uses of your ([A-Z][\w'’ ]+?) when you finish a Short or Long Rest/i.exec(
        t.text.description ?? '',
      );
    if (!m) continue;
    for (const u of uses)
      if (
        u.feat.toLowerCase() === m[1].toLowerCase() ||
        u.label.toLowerCase() === m[1].toLowerCase()
      )
        u.rest = 'short-or-long';
  }

  // cantrips picked inside species traits
  for (const c of a.speciesCantrips)
    add(
      { kind: 'species', name: c.trait, id: slugOf(c.trait) },
      {
        name: nameOf(c.id),
        id: c.id,
        minLevel: 1,
        cantrip: true,
        free: false,
        atWill: false,
        slots: false,
        freeUses: 1,
      },
      { own: c.own },
    );

  // cantrips picked inside class and subclass features: cast with that class's ability
  for (const c of a.classCantrips ?? [])
    add(
      { kind: c.owner.type, name: c.trait, id: slugOf(c.trait), classId: c.owner.classId },
      {
        name: nameOf(c.id),
        id: c.id,
        minLevel: 1,
        cantrip: c.spell ? null : true,
        free: !!c.free,
        atWill: false,
        slots: false,
        freeUses: 1,
      },
      // "You always have the chosen spells prepared" (a cantrip among them is simply known)
      c.spell ? { always: true } : {},
    );

  // lineage / legacy spells of a species variant: "Level 3: Faerie Fire", "Level 5: Darkness"
  const variant = chosenVariant(a.species, a.variantName);
  if (a.species && variant) {
    const trait = a.species.traits.find((t) =>
      /always have that spell prepared/i.test(t.description),
    );
    const text = trait?.description ?? '';
    const free = /without a spell slot/i.test(text) && /Long Rest/i.test(text);
    const slots = /using any spell slots/i.test(text);
    for (const l of variantLines(variant.description))
      if (l.level > 1 && l.level <= a.totalLevel)
        for (const name of l.text.split(/\s*,\s*|\s+and\s+/).map((n) => n.trim())) {
          if (!/^[A-Z]/.test(name)) continue;
          add(
            { kind: 'species', name: variant.name, id: slugOf(variant.name) },
            {
              name,
              id: slug(name),
              minLevel: l.level,
              cantrip: false,
              free,
              atWill: false,
              slots,
              freeUses: 1,
            },
            { always: true },
          );
        }
  }

  // domain, oath, circle... spells: always prepared from the class level in the table (not a 2014
  // Warlock patron's expanded list: those are only added to the list to choose from)
  for (const { sub, level } of a.subclasses) {
    // House Insignia: "Once you cast a spell using your insignia, you can't cast that spell again
    // until you finish a Long Rest" (one free cast of each spell of the table, no spell slots), with
    // the feature's own ability ("Charisma is your spellcasting ability for spells you cast with
    // your insignia")
    const once = sub.features.find(
      (f) =>
        f.level <= level &&
        /Once you cast a spell using your \w+, you can(?:'|’)t cast that spell again until you finish a Long Rest/i.test(
          f.description,
        ),
    );
    const onceAbility = once ? featRules(once).ability : null;
    for (const row of expandsSpellList(sub)
      ? []
      : (chosenSpellRows(sub, a.ch, a.related) ?? sub.spells ?? []))
      if (row.classLevel <= level)
        for (const name of row.spells)
          add(
            {
              kind: 'subclass',
              name: once?.name ?? sub.name,
              id: slugOf(once?.name ?? sub.name),
              classId: sub.classId,
            },
            {
              name,
              id: slug(name),
              minLevel: 1,
              cantrip: null,
              free: !!once,
              atWill: false,
              slots: !once,
              freeUses: 1,
            },
            {
              always: true,
              own: onceAbility?.mode === 'fixed' ? onceAbility.ability : null,
            },
          );
  }
  return { spells, uses, resistances, missing };
}

// -- combat ----------------------------------------------------------------------------------------

/** Notes for the effects a fighting style or feat has that the attack table can't apply by itself. */
const COMBAT_NOTES: Record<string, string> = {
  'Great Weapon Fighting': 'gwf',
  'Two-Weapon Fighting': 'twf',
  Protection: 'protection',
  Interception: 'interception',
  'Great Weapon Master': 'gwm',
  Sharpshooter: 'sharpshooter',
  'Unarmed Fighting': 'unarmed',
};

/**
 * How many kinds of weapon one class's Weapon Mastery lets a character use the mastery property
 * of, at this level. Barbarian and Fighter grow with level, through a "Weapon Mastery" column in
 * their Features table; Paladin, Ranger and Rogue have no such column because their count never
 * grows — it's a fixed two kinds from the level 1 feature of the same name.
 */
function weaponMasterySlots(
  cls: DndClass,
  level: number,
  col: (cls: DndClass, level: number, name: string) => string,
): number {
  if (cls.progression.columns.includes('Weapon Mastery'))
    return parseInt(col(cls, level, 'Weapon Mastery'), 10) || 0;
  const granted = cls.progression.rows
    .slice(0, level)
    .some((r) => r.features.includes('Weapon Mastery'));
  return granted ? 2 : 0;
}

function combatOf(
  classes: { cls: DndClass; sub?: Subclass; level: number }[],
  traits: { t: TraitSource; r: TraitRules }[],
  abilities: Sheet['abilities'],
  options: { opt: ClassOption }[],
  weaponProficiencies: string[],
  items: Map<string, Item>,
  weaponMasteryChoices: string[],
  extra: {
    features: SheetFeature[];
    pb: number;
    spellDc: (classId: string) => number | null;
    keyAbility: (classId: string) => Ability | undefined;
    feats: { name: string; description: string; increased?: Ability }[];
    totalLevel: number;
    chosen: (owner: string, feature: string) => string | null;
    /** Ids of the spells the character has chosen or is given. */
    spells: Set<string>;
    /** Weapons that are monk weapons for the character (Kensei Weapons). */
    monkWeapons?: string[];
  },
): Sheet['combat'] {
  const col = (cls: DndClass, level: number, name: string) =>
    cls.progression.rows[level - 1]?.values[name] ?? '';
  const monk = classes.find((c) => c.cls.id === 'monk');
  const martial = monk ? col(monk.cls, monk.level, 'Martial Arts').toLowerCase() : '';
  const soulknife = classes.find((c) => c.sub?.id === 'rogue/soulknife');
  const masterySlots = classes.reduce((n, c) => n + weaponMasterySlots(c.cls, c.level, col), 0);
  // the player's choice, kept only while it's still valid: a weapon with a mastery property, with
  // proficiency, and no more of them than the slots the classes currently grant
  const masteryChosen = weaponMasteryChoices
    .filter((id) => {
      const item = items.get(id);
      return !!item?.weapon?.mastery && proficientWith(weaponProficiencies, item);
    })
    .slice(0, masterySlots);
  const combat: Sheet['combat'] = {
    rangedAttack: traits.reduce((n, x) => n + x.r.attack.ranged, 0),
    duelingDamage: traits.reduce((n, x) => n + x.r.attack.duelingDamage, 0),
    thrownDamage: traits.reduce((n, x) => n + x.r.attack.thrownDamage, 0),
    martialArts: /^\d+d\d+$/.test(martial) ? martial : null,
    ...(extra.monkWeapons?.length ? { monkWeapons: [...new Set(extra.monkWeapons)] } : {}),
    unarmedFighting: traits.some((x) => x.t.kind === 'feat' && x.t.name === 'Unarmed Fighting'),
    masterySlots,
    masteryChosen,
    psychicBlades: !!soulknife && soulknife.level >= 3,
    soulBlades: !!soulknife && soulknife.level >= 9,
    critRange: critRangeOf(extra.features),
    naturalWeapons: naturals(traits.filter((x) => x.t.kind === 'species').map((x) => x.t.text)),
    unarmedType:
      traits
        .filter((x) => x.t.kind === 'species')
        .map((x) => unarmedTypeOf(x.t.text.description))
        .find((t) => !!t) ?? null,
    beastWeapons: traits
      .filter((x) => x.t.kind === 'subclass' && x.t.name === 'Form of the Beast')
      .flatMap((x) => beastFormsOf(x.t.text.description)),
    beastMagical: traits.some((x) => x.t.kind === 'subclass' && x.t.name === 'Bestial Soul'),
    pactBlade: options.some((o) => o.opt.id === 'eldritch-invocation/pact-of-the-blade'),
    notes: [],
    stats: [],
  };
  for (const { t } of traits) {
    const id = t.kind === 'feat' ? COMBAT_NOTES[t.name] : undefined;
    if (id) combat.notes.push({ id, source: t.name });
  }
  const barb = classes.find((c) => c.cls.id === 'barbarian');
  let rageDamage = 0;
  if (barb) {
    const dmg = col(barb.cls, barb.level, 'Rage Damage');
    rageDamage = parseInt(dmg, 10) || 0;
    // the text adds the sign ("+{n} damage"): the number alone
    if (dmg) combat.notes.push({ id: 'rage', source: 'Rage', params: { n: rageDamage } });
    combat.rageDamage = rageDamage;
  }
  const rogue = classes.find((c) => c.cls.id === 'rogue');
  if (rogue) {
    const dice = col(rogue.cls, rogue.level, 'Sneak Attack');
    if (dice) combat.notes.push({ id: 'sneak', source: 'Sneak Attack', params: { n: dice } });
  }
  // Arcane Empowerment: "When you attack with a magic weapon, you can use your Intelligence
  // modifier, instead of Strength or Dexterity modifier, for the attack and damage rolls";
  // Bladework (while the Bladesong is active): "Whenever you attack with a weapon with which you
  // have proficiency, you can use your Intelligence modifier for the attack and damage rolls"
  for (const f of extra.features) {
    const text = (f.description ?? '').replace(/\*+/g, '').replace(/\s+/g, ' ');
    const m =
      /\b(?:When|Whenever) you attack with (a magic weapon|a weapon with which you have proficiency), you can use your Intelligence modifier,? (?:instead of Strength or Dexterity(?: modifier)?,? )?for the attack and damage rolls/i.exec(
        text,
      );
    if (!m) continue;
    const state = ACTIVE_STATES.find(
      (d) => d.feature?.name === f.name && d.feature.sub === f.source.id,
    );
    (combat.intWeapons ??= []).push({
      only: /magic/i.test(m[1]) ? 'magic' : 'proficient',
      state: state?.id ?? null,
    });
  }
  for (const { opt } of options)
    if (opt.id === 'eldritch-invocation/lifedrinker')
      combat.notes.push({ id: 'lifedrinker', source: opt.name });
  for (const { opt } of options)
    if (opt.id === 'eldritch-invocation/agonizing-blast')
      combat.notes.push({
        id: 'agonizing',
        source: opt.name,
        params: { n: Math.max(0, abilities.CHA.modifier) },
      });
  // damage on top of a hit, healing, temporary hit points, bonuses and DCs of class features
  const numbers = featureNumbers({
    classes: classes.map((c) => ({ id: c.cls.id, level: c.level, subclassId: c.sub?.id ?? null })),
    features: extra.features,
    pb: extra.pb,
    abilities,
    martialArts: combat.martialArts,
    rageDamage,
    spellDc: extra.spellDc,
    keyAbility: extra.keyAbility,
    column: (id, name) => {
      const c = classes.find((x) => x.cls.id === id);
      return c ? col(c.cls, c.level, name) : '';
    },
    feats: extra.feats,
    totalLevel: extra.totalLevel,
    chosen: extra.chosen,
  });
  combat.notes.push(...numbers.notes);
  combat.stats.push(...numbers.stats);
  // spells that add damage to every hit (Hex), when the character has them
  if (extra.spells.has('hex')) combat.notes.push({ id: 'hex', source: 'Hex' });
  return combat;
}

/** The natural weapons the species traits state (each trait once). */
function naturals(texts: RuleText[]) {
  const out: NaturalWeapon[] = [];
  for (const t of texts) {
    const w = naturalWeaponOf(t.name, t.description);
    if (w && !out.some((x) => x.name === w.name && x.dice === w.dice && x.type === w.type))
      out.push(w);
  }
  return out;
}

/**
 * The d20 roll from which attacks score a critical hit: "Your attack rolls with weapons and
 * Unarmed Strikes can score a Critical Hit on a roll of 19 or 20" (Improved Critical) or "18-20"
 * (Superior Critical). The lowest the sheet's features give.
 */
export function critRangeOf(features: Pick<SheetFeature, 'name' | 'description'>[]): number {
  let range = 20;
  for (const f of features) {
    if (f.name !== 'Improved Critical' && f.name !== 'Superior Critical') continue;
    const m = /Critical Hit on a roll of (\d+)(?: or |-)20/i.exec(f.description);
    if (m) range = Math.min(range, Number(m[1]));
  }
  return range;
}

/**
 * A subclass only some species may follow ("Restriction: Dwarves Only" - Path of the Battlerager:
 * "Only dwarves can follow..."; the DM can lift it): the people it names when the character's
 * species isn't one of them, null otherwise. The species counts when its name says so or its
 * description makes it one of them ("Duergar are dwarves whose...").
 */
export function onlyFor(sub: Subclass, species: Species | null | undefined): string | null {
  const rule = sub.features.find((f) => /^Restriction:/i.test(f.name));
  const who = /\bOnly (\w+) can\b/i.exec(rule?.description ?? '')?.[1]?.toLowerCase();
  if (!who) return null;
  const one = who.replace(/ves$/, 'f').replace(/s$/, '');
  if (!species) return who;
  const name = `${species.id} ${species.name}`.toLowerCase();
  const first = (species.description ?? '').replace(/[*_]/g, '').split(/(?<=\.)\s/)[0];
  const isOne = name.includes(one) || new RegExp(`\\bare (?:\\w+ )?${who}\\b`, 'i').test(first);
  return isOne ? null : who;
}

/**
 * A subclass whose spells depend on a choice made in a feature (Circle of the Land: "choose one
 * type of land ... Consult the table below that corresponds to the chosen type"): the rows of the
 * chosen option's table, [] while nothing is chosen. null: its spells don't depend on a choice.
 */
export function chosenSpellRows(
  sub: Subclass,
  ch: Character,
  related?: ReadonlyMap<string, Subclass>,
): { classLevel: number; spells: string[] }[] | null {
  for (const f of sub.features) {
    const split = featureChoice(f.description, related);
    if (!split || !split.options.some((o) => /^\|\s*\d+\s*\|/m.test(o.text))) continue;
    const chosen = ch.choices.traitChoices?.[featureChoiceKey(sub.id, f.name)];
    const option = split.options.find((o) => o.name === chosen);
    if (!option) return [];
    return [...option.text.matchAll(/^\|\s*(\d+)\s*\|\s*([^|]+?)\s*\|/gm)].map((m) => ({
      classLevel: Number(m[1]),
      spells: m[2]
        .split(/,\s*/)
        .map((x) => x.trim())
        .filter(Boolean),
    }));
  }
  return null;
}
