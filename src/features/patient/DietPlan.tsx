import React, { useState, useEffect, useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import { useAuth } from '../../context/AuthContext';
import { 
  fetchHydration, 
  saveHydration,
  fetchWellnessProfile,
  saveWellnessProfile,
  fetchHydrationHistory,
  fetchDailyChecklist,
  saveDailyChecklist,
  fetchUserScans,
  chatWithAssistant,
} from '../../lib/api';
import type {
  WellnessProfile,
  HydrationDayLog,
  PredictResponse
} from '../../lib/api';
import { 
  Apple, 
  Droplet, 
  Sparkles, 
  CheckCircle2, 
  Sun, 
  ShieldAlert, 
  ShieldCheck, 
  Calendar, 
  UserCheck, 
  Edit3, 
  Check, 
  Flame, 
  ExternalLink,
  Bot,
  AlertCircle
} from 'lucide-react';
import {
  ResponsiveContainer,
  BarChart,
  Bar,
  XAxis,
  YAxis,
  Tooltip,
  ReferenceLine,
  Cell
} from 'recharts';

interface DietPlanProps {
  onNavigate?: (path: string) => void;
}

interface IndianFoodItem {
  id: string;
  name: string;
  category: 'fruit' | 'veg' | 'seed' | 'dairy' | 'tea' | 'protein' | 'egg' | 'fish';
  restriction: 'all' | 'dairy' | 'egg' | 'fish';
  nutrientLine: string;
  icon: string;
}

const INDIAN_FOODS_CATALOG: IndianFoodItem[] = [
  { id: 'amla', name: 'Amla (Indian Gooseberry)', category: 'fruit', restriction: 'all', nutrientLine: 'Rich in Vitamin C & bioflavonoids for collagen synthesis', icon: '🍈' },
  { id: 'papaya', name: 'Papaya', category: 'fruit', restriction: 'all', nutrientLine: 'Abundant in papain enzymes & beta-carotene for cell renewal', icon: '🥭' },
  { id: 'guava', name: 'Guava', category: 'fruit', restriction: 'all', nutrientLine: 'High antioxidant & lycopene density to combat oxidative stress', icon: '🍐' },
  { id: 'citrus', name: 'Oranges / Sweet Lime (Mosambi)', category: 'fruit', restriction: 'all', nutrientLine: 'Vitamin C & potassium supporting microcirculation', icon: '🍊' },
  { id: 'spinach', name: 'Spinach (Palak)', category: 'veg', restriction: 'all', nutrientLine: 'Folate, lutein, and non-heme iron to nourish skin cells', icon: '🥬' },
  { id: 'carrots', name: 'Carrots (Gajar)', category: 'veg', restriction: 'all', nutrientLine: 'Beta-carotene for epidermal photoprotection and smoothness', icon: '🥕' },
  { id: 'tomatoes', name: 'Tomatoes (Tamatar)', category: 'veg', restriction: 'all', nutrientLine: 'Concentrated lycopene helping reduce UV erythema', icon: '🍅' },
  { id: 'walnuts', name: 'Walnuts (Akhrot)', category: 'seed', restriction: 'all', nutrientLine: 'Plant ALA omega-3s reinforcing epidermal lipid barrier', icon: '🥜' },
  { id: 'flaxseeds', name: 'Flaxseeds (Alsi)', category: 'seed', restriction: 'all', nutrientLine: 'Lignans & omega-3 fats to lock in moisture retention', icon: '🌱' },
  { id: 'almonds', name: 'Almonds (Badam)', category: 'seed', restriction: 'all', nutrientLine: 'Alpha-tocopherol (Vitamin E) protecting cell membranes', icon: '🌰' },
  { id: 'curd', name: 'Curd / Dahi', category: 'dairy', restriction: 'dairy', nutrientLine: 'Probiotics and lactic acid supporting gut-skin barrier axis', icon: '🥣' },
  { id: 'green_tea', name: 'Green Tea', category: 'tea', restriction: 'all', nutrientLine: 'EGCG polyphenols soothing reactivity and cellular oxidative stress', icon: '🍵' },
  { id: 'lentils', name: 'Moong / Masoor Dal', category: 'protein', restriction: 'all', nutrientLine: 'Bioavailable plant protein and zinc for dermal tissue repair', icon: '🍲' },
  { id: 'eggs', name: 'Eggs (Anda)', category: 'egg', restriction: 'egg', nutrientLine: 'Complete amino acids, choline, and lutein for tissue renewal', icon: '🥚' },
  { id: 'fish', name: 'Fish (Rohu / Hilsa / Salmon)', category: 'fish', restriction: 'fish', nutrientLine: 'Marine EPA & DHA omega-3s that soothe cellular inflammation', icon: '🐟' }
];

const FITZPATRICK_SWATCHES = [
  { tone: 1, label: 'I: Very Fair', color: '#f8d9ce' },
  { tone: 2, label: 'II: Fair', color: '#f0c7a8' },
  { tone: 3, label: 'III: Medium', color: '#d8a779' },
  { tone: 4, label: 'IV: Olive', color: '#b27a4d' },
  { tone: 5, label: 'V: Brown', color: '#824e2d' },
  { tone: 6, label: 'VI: Deep Brown', color: '#442817' },
];

export const DietPlan: React.FC<DietPlanProps> = ({ onNavigate }) => {
  const { user } = useAuth();
  const { t, i18n } = useTranslation();

  // Profile state
  const [profile, setProfile] = useState<WellnessProfile | null>(null);
  const [isEditingProfile, setIsEditingProfile] = useState<boolean>(false);
  const [profileSaving, setProfileSaving] = useState<boolean>(false);
  const [profileSuccessMsg, setProfileSuccessMsg] = useState<string | null>(null);

  // Profile Form Draft
  const [weightInput, setWeightInput] = useState<number>(65);
  const [ageGroupInput, setAgeGroupInput] = useState<'under_18' | '18_40' | '41_60' | '60_plus'>('18_40');
  const [dietTypeInput, setDietTypeInput] = useState<'vegetarian' | 'eggetarian' | 'non_vegetarian' | 'vegan'>('vegetarian');
  const [skinToneInput, setSkinToneInput] = useState<number>(3);
  const [outdoorHoursInput, setOutdoorHoursInput] = useState<'0_1' | '1_3' | '3_plus'>('1_3');
  const [allergiesInput, setAllergiesInput] = useState<string>('');

  // Hydration state
  const [waterMl, setWaterMl] = useState<number>(0);
  const [isSyncing, setIsSyncing] = useState<boolean>(false);
  const [lastSaved, setLastSaved] = useState<string | null>(null);

  // History & Streak state
  const [history, setHistory] = useState<HydrationDayLog[]>([]);
  const [streak, setStreak] = useState<number>(0);
  const [loadingHistory, setLoadingHistory] = useState<boolean>(true);

  // Daily Checklist state
  const [completedChecklist, setCompletedChecklist] = useState<string[]>([]);
  const [savingChecklist, setSavingChecklist] = useState<boolean>(false);

  // Scans state
  const [latestScan, setLatestScan] = useState<PredictResponse | null>(null);
  const [loadingScans, setLoadingScans] = useState<boolean>(true);

  // AI Explanation state
  const [aiExplanation, setAiExplanation] = useState<string | null>(null);
  const [isExplaining, setIsExplaining] = useState<boolean>(false);
  const [aiError, setAiError] = useState<string | null>(null);

  const todayStr = useMemo(() => new Date().toISOString().split('T')[0], []);

  // Compute hydration goal from weight: weight * 35 ml, rounded to nearest 50 ml, clamped 1500-3500 ml
  const activeWeight = profile ? profile.weight : weightInput;
  const hydrationGoal = useMemo(() => {
    const raw = (activeWeight || 65) * 35;
    const rounded = Math.round(raw / 50) * 50;
    return Math.max(1500, Math.min(3500, rounded));
  }, [activeWeight]);

  // Load all user data on mount
  useEffect(() => {
    let isMounted = true;

    async function loadData() {
      try {
        // 1. Profile
        const prof = await fetchWellnessProfile();
        if (isMounted) {
          if (prof) {
            setProfile(prof);
            setWeightInput(prof.weight);
            setAgeGroupInput(prof.age_group);
            setDietTypeInput(prof.diet_type);
            setSkinToneInput(prof.skin_tone);
            setOutdoorHoursInput(prof.outdoor_hours);
            setAllergiesInput(prof.allergies || '');
            setIsEditingProfile(false);
          } else {
            setIsEditingProfile(true);
          }
        }
      } catch (err) {
        console.error('Failed to load profile:', err);
      }

      // 2. Today's hydration
      try {
        const hyd = await fetchHydration(todayStr);
        if (isMounted) {
          setWaterMl(hyd.amount_ml);
        }
      } catch {
        // Fallback default
      }

      // 3. 7-Day History & Streak
      try {
        setLoadingHistory(true);
        const histData = await fetchHydrationHistory(7);
        if (isMounted) {
          setHistory(histData.history || []);
          setStreak(histData.streak || 0);
        }
      } catch (err) {
        console.error('Failed to load hydration history:', err);
      } finally {
        if (isMounted) setLoadingHistory(false);
      }

      // 4. Daily checklist
      try {
        const chk = await fetchDailyChecklist(todayStr);
        if (isMounted) {
          setCompletedChecklist(chk || []);
        }
      } catch (err) {
        console.error('Failed to load daily checklist:', err);
      }

      // 5. Scans
      try {
        setLoadingScans(true);
        const scans = await fetchUserScans();
        if (isMounted && scans.length > 0) {
          setLatestScan(scans[0]);
        }
      } catch (err) {
        console.error('Failed to load user scans:', err);
      } finally {
        if (isMounted) setLoadingScans(false);
      }
    }

    loadData();

    return () => {
      isMounted = false;
    };
  }, [user, todayStr]);

  // Save profile
  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    setProfileSaving(true);
    setProfileSuccessMsg(null);
    try {
      const payload: WellnessProfile = {
        weight: Number(weightInput),
        age_group: ageGroupInput,
        diet_type: dietTypeInput,
        skin_tone: Number(skinToneInput),
        outdoor_hours: outdoorHoursInput,
        allergies: allergiesInput.trim()
      };
      const saved = await saveWellnessProfile(payload);
      setProfile(saved);
      setIsEditingProfile(false);
      setProfileSuccessMsg(t('wellness.profileSaved', 'Profile saved successfully!'));

      // Also sync current hydration target to match new goal
      await saveHydration(waterMl, hydrationGoal, todayStr);
      setTimeout(() => setProfileSuccessMsg(null), 3500);
    } catch (err) {
      console.error('Error saving profile:', err);
      alert('Could not save profile. Please check server connection.');
    } finally {
      setProfileSaving(false);
    }
  };

  // Water increment / reset
  const updateWater = async (newAmount: number) => {
    const clamped = Math.max(0, Math.min(hydrationGoal + 2000, newAmount));
    setWaterMl(clamped);
    setIsSyncing(true);
    try {
      await saveHydration(clamped, hydrationGoal, todayStr);
      setLastSaved(new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }));
      // Refresh history to reflect updated amount
      const histData = await fetchHydrationHistory(7);
      setHistory(histData.history || []);
      setStreak(histData.streak || 0);
    } catch {
      // Ignore network glitch
    } finally {
      setIsSyncing(false);
    }
  };

  // Daily checklist toggle
  const toggleChecklistItem = async (itemId: string) => {
    setSavingChecklist(true);
    const updated = completedChecklist.includes(itemId)
      ? completedChecklist.filter(id => id !== itemId)
      : [...completedChecklist, itemId];

    setCompletedChecklist(updated);
    try {
      await saveDailyChecklist(updated, todayStr);
    } catch (err) {
      console.error('Failed to save checklist:', err);
    } finally {
      setSavingChecklist(false);
    }
  };

  // Dynamic Rule-based Plan Generation
  const activeProfile = profile || {
    weight: weightInput,
    age_group: ageGroupInput,
    diet_type: dietTypeInput,
    skin_tone: skinToneInput,
    outdoor_hours: outdoorHoursInput,
    allergies: allergiesInput
  };

  // 1. Food suggestions: 5-6 common Indian foods filtered by diet & allergies
  const recommendedFoods = useMemo(() => {
    const userDiet = activeProfile.diet_type;
    const allergiesStr = (activeProfile.allergies || '').toLowerCase();

    return INDIAN_FOODS_CATALOG.filter(food => {
      // Diet type restrictions
      if (userDiet === 'vegan' && (food.restriction === 'dairy' || food.restriction === 'egg' || food.restriction === 'fish')) {
        return false;
      }
      if (userDiet === 'vegetarian' && (food.restriction === 'egg' || food.restriction === 'fish')) {
        return false;
      }
      if (userDiet === 'eggetarian' && food.restriction === 'fish') {
        return false;
      }

      // Allergies matching
      if (allergiesStr) {
        if ((allergiesStr.includes('nut') || allergiesStr.includes('almond') || allergiesStr.includes('walnut')) && (food.id === 'walnuts' || food.id === 'almonds')) {
          return false;
        }
        if ((allergiesStr.includes('dairy') || allergiesStr.includes('milk') || allergiesStr.includes('curd') || allergiesStr.includes('lactose')) && food.id === 'curd') {
          return false;
        }
        if (allergiesStr.includes('egg') && food.id === 'eggs') {
          return false;
        }
        if ((allergiesStr.includes('fish') || allergiesStr.includes('seafood')) && food.id === 'fish') {
          return false;
        }
        if ((allergiesStr.includes('citrus') || allergiesStr.includes('orange') || allergiesStr.includes('lemon')) && food.id === 'citrus') {
          return false;
        }
        if ((allergiesStr.includes('papaya')) && food.id === 'papaya') {
          return false;
        }
        if ((allergiesStr.includes('tomato')) && food.id === 'tomatoes') {
          return false;
        }
      }

      return true;
    }).slice(0, 6);
  }, [activeProfile.diet_type, activeProfile.allergies]);

  // 2. Photoprotection Guidance
  const sunPlan = useMemo(() => {
    const tone = activeProfile.skin_tone;
    const hours = activeProfile.outdoor_hours;

    let spfText = 'SPF 30 Broad-Spectrum';
    let toneSensitivity = 'Moderate UV sensitivity';
    if (tone <= 2) {
      spfText = 'SPF 50+ Broad-Spectrum (PA++++)';
      toneSensitivity = 'Higher vulnerability to sunburn & photo-damage';
    } else if (tone <= 4) {
      spfText = 'SPF 30–50 Broad-Spectrum (PA+++)';
      toneSensitivity = 'Moderate UV sensitivity with tanning tendency';
    } else {
      spfText = 'SPF 30 Broad-Spectrum (PA+++)';
      toneSensitivity = 'Natural melanin defense; protects against hyperpigmentation & photoaging';
    }

    let routine = 'Apply broad-spectrum sunscreen each morning. Avoid intense 10 AM – 4 PM sun without shade.';
    if (hours === '1_3') {
      routine = 'Reapply sunscreen every 2 hours when outdoors. Wear UV-blocking sunglasses, and seek shade during peak sunlight (10 AM – 4 PM).';
    } else if (hours === '3_plus') {
      routine = 'Strict photoprotection: Reapply sunscreen every 2 hours or post-perspiration. Wear a wide-brimmed hat, UV sunglasses, and UPF clothing.';
    }

    return { spfText, toneSensitivity, routine };
  }, [activeProfile.skin_tone, activeProfile.outdoor_hours]);

  // 3. Age-Specific Guidance
  const ageGuidance = useMemo(() => {
    switch (activeProfile.age_group) {
      case 'under_18':
        return 'Youth & Sports Care: Use sweat-resistant sunscreen during school sports and outdoor recreation; stay consistently hydrated throughout physical activity.';
      case '18_40':
        return 'Active Urban Care: Balance screen-induced blue light and outdoor UV with daily broad-spectrum SPF and antioxidant hydration.';
      case '41_60':
        return 'Barrier Maintenance: Reinforce skin elasticity with ceramides, topical hydration, and foods rich in natural polyphenols.';
      case '60_plus':
        return 'Senior Skin Barrier Care: Mature skin loses natural lipids more quickly; use gentle fragrance-free moisturizers, lukewarm water, and avoid harsh soaps.';
      default:
        return 'Maintain routine daily hydration and broad-spectrum sun care.';
    }
  }, [activeProfile.age_group]);

  // 4. Scan-Aware Guidance
  const scanGuidance = useMemo(() => {
    if (!latestScan) return null;
    const malignantScore = (latestScan.probabilities?.mel || 0) + (latestScan.probabilities?.bcc || 0) + (latestScan.probabilities?.akiec || 0);
    const isElevated = malignantScore >= 0.30 || latestScan.flag_score >= 0.30 || ['mel', 'bcc', 'akiec'].includes(latestScan.top_class_code);

    if (isElevated) {
      return {
        level: 'elevated' as const,
        scoreText: `${(malignantScore * 100).toFixed(1)}%`,
        headline: 'Protect & Monitor Area of Concern',
        body: 'Your recent screening flagged elevated risk. Shield this specific skin region completely from direct sunlight with UPF fabric or mineral sunscreen, avoid scratching or physical friction, and schedule a re-scan or clinical check in 2 weeks.'
      };
    } else {
      return {
        level: 'routine' as const,
        scoreText: `${(malignantScore * 100).toFixed(1)}%`,
        headline: 'Routine Skin Maintenance',
        body: 'Your recent scan indicates benign characteristics. Continue routine monthly skin self-checks (ABCDE rule), and maintain daily epidermal moisture.'
      };
    }
  }, [latestScan]);

  // Checklist Items
  const checklistItems = useMemo(() => [
    { id: 'water', label: `Drink at least ${hydrationGoal} ml of water today` },
    { id: 'fruits', label: 'Consume 2 servings of antioxidant-rich fruits or vegetables' },
    { id: 'sunscreen', label: 'Apply broad-spectrum SPF before outdoor exposure' },
    { id: 'moisturize', label: 'Moisturize skin barrier post-bath or before sleeping' },
    { id: 'peak_sun', label: 'Avoid unprotected midday sun exposure (10 AM – 4 PM)' }
  ], [hydrationGoal]);

  // AI Explanation Handler
  const handleExplainPlan = async () => {
    setIsExplaining(true);
    setAiError(null);
    setAiExplanation(null);

    const currentLang = (i18n.language && ['en', 'hi', 'kn'].includes(i18n.language) ? i18n.language : 'en') as 'en' | 'hi' | 'kn';

    const promptMessage = `Please provide a friendly, educational explanation of my personalized skin wellness plan.
My Profile:
- Weight: ${activeProfile.weight} kg (Hydration Goal: ${hydrationGoal} ml)
- Age group: ${activeProfile.age_group}
- Diet type: ${activeProfile.diet_type}
- Skin tone: Fitzpatrick Type ${activeProfile.skin_tone}
- Daily outdoor hours: ${activeProfile.outdoor_hours}
- Allergies/Avoid: ${activeProfile.allergies || 'None'}
- Top recommended foods: ${recommendedFoods.map(f => f.name).join(', ')}
- Sun strategy: ${sunPlan.spfText}, ${sunPlan.routine}
${latestScan ? `- Latest scan malignant risk score: ${(latestScan.flag_score * 100).toFixed(1)}%` : '- No prior scans'}

Please explain in simple terms why these foods, sun strategies, and hydration targets are beneficial for my skin health. Remind me that nutrition is general wellness and not a medical cure.`;

    try {
      const res = await chatWithAssistant({
        messages: [{ role: 'user', content: promptMessage }],
        language: currentLang,
        latest_scan: latestScan ? {
          top_class: latestScan.top_class,
          confidence: latestScan.confidence,
          risk_flag: latestScan.risk_flag,
          flag_score: latestScan.flag_score,
          probabilities: latestScan.probabilities
        } : null
      });

      if (res && res.reply) {
        setAiExplanation(res.reply);
      } else {
        setAiError('Could not generate an explanation at this time.');
      }
    } catch {
      setAiError('AI Assistant explanation unavailable. Please check your backend connection.');
    } finally {
      setIsExplaining(false);
    }
  };

  const percentage = hydrationGoal > 0 ? Math.round((waterMl / hydrationGoal) * 100) : 0;

  // Chart data formatting
  const chartData = useMemo(() => {
    return history.map(h => ({
      date: h.date.slice(5), // 'MM-DD'
      intake: h.amount_ml,
      target: h.target_ml || hydrationGoal,
      achieved: h.achieved
    }));
  }, [history, hydrationGoal]);

  const hasHistoryData = history.some(h => h.amount_ml > 0);

  return (
    <div className="max-w-5xl mx-auto py-6 px-4 space-y-6">
      
      {/* Header */}
      <div className="border-b border-zinc-800 pb-4 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <div className="flex items-center gap-2 text-emerald-400 text-xs font-mono tracking-wider uppercase mb-1">
            <Apple className="w-3.5 h-3.5" /> {t('wellness.title', 'Diet & Wellness')}
          </div>
          <h1 className="text-2xl font-bold text-zinc-100 tracking-tight">
            {t('wellness.planTitle', 'Personalized Skin Wellness Plan')}
          </h1>
          <p className="text-xs text-zinc-400">
            {t('wellness.subtitle', 'Personalized nutrition, hydration goals, and photoprotection habits.')}
          </p>
        </div>

        {/* Profile edit toggle button */}
        {profile && !isEditingProfile && (
          <button
            onClick={() => setIsEditingProfile(true)}
            className="flex items-center gap-2 px-3.5 py-2 rounded-xl bg-zinc-900 border border-zinc-700 text-xs font-medium text-zinc-300 hover:text-white hover:border-zinc-500 transition self-start sm:self-auto"
          >
            <Edit3 className="w-3.5 h-3.5 text-emerald-400" />
            {t('wellness.editProfile', 'Edit Profile')}
          </button>
        )}
      </div>

      {/* Profile Setup / Edit Card */}
      {(!profile || isEditingProfile) && (
        <div className="glass-panel p-6 rounded-3xl border border-zinc-700 bg-zinc-950/80 shadow-xl space-y-5">
          <div className="flex items-center justify-between border-b border-zinc-800 pb-3">
            <div className="flex items-center gap-2.5">
              <div className="w-8 h-8 rounded-full bg-emerald-500/10 flex items-center justify-center text-emerald-400">
                <UserCheck className="w-4 h-4" />
              </div>
              <div>
                <h2 className="text-sm font-bold text-zinc-100">
                  {t('wellness.profileTitle', 'Your Profile')}
                </h2>
                {!profile && (
                  <p className="text-xs text-emerald-400 font-medium">
                    {t('wellness.noProfilePrompt', 'Fill this in to get your personal plan')}
                  </p>
                )}
              </div>
            </div>

            {profile && (
              <button
                type="button"
                onClick={() => setIsEditingProfile(false)}
                className="text-xs text-zinc-400 hover:text-zinc-200"
              >
                Cancel
              </button>
            )}
          </div>

          <form onSubmit={handleSaveProfile} className="space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
              
              {/* Weight */}
              <div className="space-y-1.5">
                <label className="text-xs font-semibold text-zinc-300">
                  {t('wellness.weight', 'Weight (kg)')}
                </label>
                <input
                  type="number"
                  min="30"
                  max="200"
                  required
                  value={weightInput}
                  onChange={(e) => setWeightInput(Math.max(1, Number(e.target.value)))}
                  className="w-full bg-zinc-900 border border-zinc-800 rounded-xl px-3.5 py-2 text-xs text-zinc-100 focus:outline-none focus:border-emerald-500"
                />
              </div>

              {/* Age Group */}
              <div className="space-y-1.5">
                <label className="text-xs font-semibold text-zinc-300">
                  {t('wellness.ageGroup', 'Age Group')}
                </label>
                <select
                  value={ageGroupInput}
                  onChange={(e) => setAgeGroupInput(e.target.value as any)}
                  className="w-full bg-zinc-900 border border-zinc-800 rounded-xl px-3 py-2 text-xs text-zinc-100 focus:outline-none focus:border-emerald-500"
                >
                  <option value="under_18">{t('wellness.under18', 'Under 18')}</option>
                  <option value="18_40">{t('wellness.age18_40', '18 - 40')}</option>
                  <option value="41_60">{t('wellness.age41_60', '41 - 60')}</option>
                  <option value="60_plus">{t('wellness.age60_plus', '60+')}</option>
                </select>
              </div>

              {/* Diet Type */}
              <div className="space-y-1.5">
                <label className="text-xs font-semibold text-zinc-300">
                  {t('wellness.dietType', 'Diet Type')}
                </label>
                <select
                  value={dietTypeInput}
                  onChange={(e) => setDietTypeInput(e.target.value as any)}
                  className="w-full bg-zinc-900 border border-zinc-800 rounded-xl px-3 py-2 text-xs text-zinc-100 focus:outline-none focus:border-emerald-500"
                >
                  <option value="vegetarian">{t('wellness.vegetarian', 'Vegetarian')}</option>
                  <option value="eggetarian">{t('wellness.eggetarian', 'Eggetarian')}</option>
                  <option value="non_vegetarian">{t('wellness.non_vegetarian', 'Non-Vegetarian')}</option>
                  <option value="vegan">{t('wellness.vegan', 'Vegan')}</option>
                </select>
              </div>

              {/* Outdoor Hours */}
              <div className="space-y-1.5">
                <label className="text-xs font-semibold text-zinc-300">
                  {t('wellness.outdoorHours', 'Average Hours Outdoors / Day')}
                </label>
                <select
                  value={outdoorHoursInput}
                  onChange={(e) => setOutdoorHoursInput(e.target.value as any)}
                  className="w-full bg-zinc-900 border border-zinc-800 rounded-xl px-3 py-2 text-xs text-zinc-100 focus:outline-none focus:border-emerald-500"
                >
                  <option value="0_1">{t('wellness.hours0_1', '0 - 1 hours')}</option>
                  <option value="1_3">{t('wellness.hours1_3', '1 - 3 hours')}</option>
                  <option value="3_plus">{t('wellness.hours3_plus', '3+ hours')}</option>
                </select>
              </div>

              {/* Skin Tone Selector (6-step) */}
              <div className="sm:col-span-2 space-y-1.5">
                <div className="flex items-center justify-between">
                  <label className="text-xs font-semibold text-zinc-300">
                    {t('wellness.skinTone', 'Skin Tone')}
                  </label>
                  <span className="text-[11px] text-zinc-400 font-mono">
                    Fitzpatrick Type {skinToneInput}
                  </span>
                </div>
                <div className="grid grid-cols-6 gap-2">
                  {FITZPATRICK_SWATCHES.map((swatch) => (
                    <button
                      key={swatch.tone}
                      type="button"
                      onClick={() => setSkinToneInput(swatch.tone)}
                      className={`h-10 rounded-xl flex items-center justify-center transition border ${
                        skinToneInput === swatch.tone
                          ? 'border-emerald-400 ring-2 ring-emerald-500/40 scale-105'
                          : 'border-zinc-700 hover:border-zinc-500 opacity-80 hover:opacity-100'
                      }`}
                      style={{ backgroundColor: swatch.color }}
                      title={swatch.label}
                    >
                      {skinToneInput === swatch.tone && (
                        <Check className="w-4 h-4 text-zinc-950 font-bold" />
                      )}
                    </button>
                  ))}
                </div>
                <p className="text-[10px] text-zinc-500">
                  {t('wellness.skinToneDesc', 'Fitzpatrick scale (1: very fair to 6: deep brown)')}
                </p>
              </div>

              {/* Allergies */}
              <div className="sm:col-span-2 lg:col-span-3 space-y-1.5">
                <label className="text-xs font-semibold text-zinc-300">
                  {t('wellness.allergies', 'Allergies or foods to avoid')}
                </label>
                <input
                  type="text"
                  value={allergiesInput}
                  onChange={(e) => setAllergiesInput(e.target.value)}
                  placeholder={t('wellness.allergiesPlaceholder', 'e.g. nuts, dairy, fish, gluten')}
                  className="w-full bg-zinc-900 border border-zinc-800 rounded-xl px-3.5 py-2 text-xs text-zinc-100 focus:outline-none focus:border-emerald-500"
                />
              </div>

            </div>

            <div className="flex items-center justify-end gap-3 pt-3 border-t border-zinc-800">
              <button
                type="submit"
                disabled={profileSaving}
                className="px-5 py-2.5 bg-emerald-500 hover:bg-emerald-600 disabled:opacity-50 text-zinc-950 text-xs font-bold rounded-xl transition flex items-center gap-2"
              >
                {profileSaving ? 'Saving...' : t('wellness.saveProfile', 'Save Profile')}
              </button>
            </div>
          </form>
        </div>
      )}

      {profileSuccessMsg && (
        <div className="p-3 bg-emerald-950/60 border border-emerald-500/40 rounded-2xl text-xs text-emerald-300 flex items-center gap-2">
          <CheckCircle2 className="w-4 h-4" />
          <span>{profileSuccessMsg}</span>
        </div>
      )}

      {/* Grid: Hydration Tracker & Checklist */}
      <div className="grid grid-cols-1 md:grid-cols-12 gap-6">
        
        {/* Real Dynamic Hydration Tracker */}
        <div className="md:col-span-6 glass-panel p-6 rounded-3xl border border-zinc-800 space-y-5 flex flex-col justify-between">
          <div className="space-y-3">
            <div className="flex items-center justify-between">
              <h3 className="text-base font-bold text-zinc-100 flex items-center gap-2">
                <Droplet className="w-5 h-5 text-blue-400" /> {t('wellness.dailyHydration', 'Daily Skin Hydration')}
              </h3>
              <span className="text-xs font-mono text-blue-400 font-semibold">{waterMl} / {hydrationGoal} ml</span>
            </div>

            <p className="text-[11px] text-zinc-400">
              {t('wellness.basedOnWeight', 'Based on your weight ({{weight}} kg)', { weight: activeProfile.weight })}
              {' · '}
              <span className="text-zinc-500">Goal: {(hydrationGoal / 1000).toFixed(1)}L</span>
            </p>

            <div className="space-y-1.5">
              <div className="w-full h-4 bg-zinc-900 rounded-full overflow-hidden border border-zinc-800 p-0.5">
                <div 
                  className="h-full bg-gradient-to-r from-blue-500 to-emerald-400 rounded-full transition-all duration-500" 
                  style={{ width: `${Math.min(100, percentage)}%` }}
                />
              </div>
              <div className="flex justify-between text-[11px] text-zinc-400 font-mono">
                <span>{percentage}% Target Completed</span>
                <span>{waterMl >= hydrationGoal ? 'Goal Achieved 🎉' : `${hydrationGoal - waterMl} ml remaining`}</span>
              </div>
            </div>
          </div>

          <div className="space-y-3">
            <div className="grid grid-cols-3 gap-2">
              <button
                onClick={() => updateWater(waterMl + 250)}
                className="py-2.5 bg-zinc-900 hover:bg-zinc-800 border border-zinc-800 text-blue-400 rounded-xl text-xs font-semibold transition flex items-center justify-center gap-1"
              >
                {t('wellness.add250', '+250 ml')}
              </button>
              <button
                onClick={() => updateWater(waterMl + 500)}
                className="py-2.5 bg-zinc-900 hover:bg-zinc-800 border border-zinc-800 text-blue-400 rounded-xl text-xs font-semibold transition flex items-center justify-center gap-1"
              >
                {t('wellness.add500', '+500 ml')}
              </button>
              <button
                onClick={() => updateWater(0)}
                className="py-2.5 bg-zinc-900 hover:bg-zinc-800 border border-zinc-800 text-zinc-500 rounded-xl text-xs font-semibold transition"
              >
                {t('wellness.reset', 'Reset')}
              </button>
            </div>

            <div className="pt-1 text-[11px] font-mono text-zinc-500 flex items-center justify-between">
              <span>{t('wellness.serverLogged', 'Server Logged')}</span>
              {lastSaved && (
                <span className="text-emerald-400 flex items-center gap-1">
                  <CheckCircle2 className="w-3 h-3" /> {t('wellness.savedAt', 'Saved at {{time}}', { time: lastSaved })}
                </span>
              )}
              {isSyncing && <span className="text-blue-400 animate-pulse">{t('wellness.syncing', 'Syncing...')}</span>}
            </div>
          </div>
        </div>

        {/* Daily Checklist ("Today's actions") */}
        <div className="md:col-span-6 glass-panel p-6 rounded-3xl border border-zinc-800 space-y-4">
          <div className="flex items-center justify-between border-b border-zinc-800/80 pb-3">
            <div className="flex items-center gap-2">
              <Calendar className="w-4 h-4 text-emerald-400" />
              <h3 className="text-base font-bold text-zinc-100">
                {t('wellness.checklistTitle', "Today's Actions")}
              </h3>
            </div>
            <span className="text-[11px] font-mono text-zinc-400">
              {completedChecklist.length} / {checklistItems.length} Done
            </span>
          </div>

          <div className="space-y-2.5">
            {checklistItems.map(item => {
              const isDone = completedChecklist.includes(item.id);
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => toggleChecklistItem(item.id)}
                  disabled={savingChecklist}
                  className={`w-full text-left p-3 rounded-2xl border transition flex items-center gap-3 ${
                    isDone 
                      ? 'bg-emerald-950/20 border-emerald-500/40 text-zinc-200'
                      : 'bg-zinc-900/40 border-zinc-800/80 text-zinc-400 hover:border-zinc-700'
                  }`}
                >
                  <div className={`w-5 h-5 rounded-lg border flex items-center justify-center transition shrink-0 ${
                    isDone 
                      ? 'bg-emerald-500 border-emerald-500 text-zinc-950'
                      : 'border-zinc-700 bg-zinc-800'
                  }`}>
                    {isDone && <Check className="w-3.5 h-3.5 stroke-[3]" />}
                  </div>
                  <span className={`text-xs ${isDone ? 'line-through text-zinc-400 font-medium' : 'text-zinc-200'}`}>
                    {item.label}
                  </span>
                </button>
              );
            })}
          </div>

          <p className="text-[10px] text-zinc-500 font-mono">
            Checklist resets daily at midnight · Progress saved to database
          </p>
        </div>

      </div>

      {/* 7-Day Hydration History Chart & Streak */}
      <div className="glass-panel p-6 rounded-3xl border border-zinc-800 space-y-4">
        <div className="flex items-center justify-between flex-wrap gap-2">
          <div className="flex items-center gap-2">
            <Droplet className="w-4 h-4 text-blue-400" />
            <h3 className="text-base font-bold text-zinc-100">
              {t('wellness.historyTitle', '7-Day Hydration History')}
            </h3>
          </div>
          <div className="flex items-center gap-1.5 px-3 py-1 rounded-full bg-amber-500/10 border border-amber-500/30 text-amber-400 text-xs font-mono font-semibold">
            <Flame className="w-3.5 h-3.5 text-amber-400" />
            <span>{t('wellness.streak', '{{count}} Day Streak', { count: streak })}</span>
          </div>
        </div>

        {loadingHistory ? (
          <div className="h-44 flex items-center justify-center text-xs text-zinc-500">
            Loading hydration trends...
          </div>
        ) : !hasHistoryData ? (
          <div className="h-44 flex flex-col items-center justify-center text-center p-4 border border-dashed border-zinc-800 rounded-2xl space-y-2">
            <Droplet className="w-6 h-6 text-zinc-600" />
            <p className="text-xs text-zinc-400">
              {t('wellness.noHistory', 'No hydration logs recorded yet. Log your intake today!')}
            </p>
          </div>
        ) : (
          <div className="h-48 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={chartData} margin={{ top: 10, right: 10, left: -20, bottom: 0 }}>
                <XAxis 
                  dataKey="date" 
                  stroke="#71717a" 
                  fontSize={11} 
                  tickLine={false} 
                  axisLine={{ stroke: '#27272a' }} 
                />
                <YAxis 
                  stroke="#71717a" 
                  fontSize={11} 
                  tickLine={false} 
                  axisLine={{ stroke: '#27272a' }}
                  tickFormatter={(val) => `${val}ml`}
                />
                <Tooltip 
                  cursor={{ fill: 'rgba(255, 255, 255, 0.04)' }}
                  contentStyle={{ 
                    backgroundColor: '#18181b', 
                    borderColor: '#3f3f46', 
                    borderRadius: '0.75rem', 
                    color: '#fafafa',
                    fontSize: '12px'
                  }}
                  formatter={(value: any) => [`${value} ml`, 'Intake']}
                  labelFormatter={(lbl) => `Date: ${lbl}`}
                />
                <ReferenceLine 
                  y={hydrationGoal} 
                  stroke="#10b981" 
                  strokeDasharray="4 4" 
                  label={{ value: `Goal (${hydrationGoal}ml)`, fill: '#10b981', fontSize: 10, position: 'top' }} 
                />
                <Bar dataKey="intake" radius={[6, 6, 0, 0]}>
                  {chartData.map((entry, index) => (
                    <Cell 
                      key={`cell-${index}`} 
                      fill={entry.intake >= hydrationGoal ? '#10b981' : '#3b82f6'} 
                    />
                  ))}
                </Bar>
              </BarChart>
            </ResponsiveContainer>
          </div>
        )}
      </div>

      {/* Recommended Nutrient-Rich Foods (Filtered by Diet & Allergies) */}
      <div className="glass-panel p-6 rounded-3xl border border-zinc-800 space-y-4">
        <div className="flex items-center justify-between flex-wrap gap-2">
          <div className="flex items-center gap-2">
            <Apple className="w-5 h-5 text-emerald-400" />
            <h3 className="text-base font-bold text-zinc-100">
              {t('wellness.foodsTitle', 'Nutrient-Rich Foods for Your Diet')}
            </h3>
          </div>
          <span className="text-xs font-mono text-zinc-400">
            Diet: <strong className="text-emerald-400 uppercase">{activeProfile.diet_type.replace('_', ' ')}</strong>
            {activeProfile.allergies ? ` · Excluded: ${activeProfile.allergies}` : ''}
          </span>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
          {recommendedFoods.map((item) => (
            <div key={item.id} className="bg-zinc-900/60 p-4 rounded-2xl border border-zinc-800 space-y-1 hover:border-zinc-700 transition">
              <div className="flex items-center gap-2">
                <span className="text-xl">{item.icon}</span>
                <strong className="text-xs font-semibold text-zinc-200">{item.name}</strong>
              </div>
              <p className="text-[11px] text-zinc-400 leading-relaxed">{item.nutrientLine}</p>
            </div>
          ))}
        </div>
      </div>

      {/* Photoprotection, Age Guidance, and Scan-Aware Tips */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
        
        {/* Photoprotection */}
        <div className="glass-panel p-6 rounded-3xl border border-zinc-800 space-y-3">
          <div className="flex items-center gap-2 text-amber-400">
            <Sun className="w-5 h-5" />
            <h3 className="text-sm font-bold text-zinc-100">
              {t('wellness.sunTitle', 'Photoprotection & Sun Defense')}
            </h3>
          </div>
          <div className="space-y-1.5 text-xs">
            <div className="p-2.5 rounded-xl bg-amber-500/10 border border-amber-500/20 text-amber-300 font-semibold">
              {sunPlan.spfText}
            </div>
            <p className="text-[11px] text-zinc-400">
              Fitzpatrick Type {activeProfile.skin_tone}: {sunPlan.toneSensitivity}.
            </p>
            <p className="text-[11px] text-zinc-300 leading-relaxed pt-1">
              {sunPlan.routine}
            </p>
          </div>
        </div>

        {/* Age-Specific Care */}
        <div className="glass-panel p-6 rounded-3xl border border-zinc-800 space-y-3">
          <div className="flex items-center gap-2 text-blue-400">
            <Sparkles className="w-5 h-5" />
            <h3 className="text-sm font-bold text-zinc-100">
              {t('wellness.ageTitle', 'Age-Specific Care')}
            </h3>
          </div>
          <div className="space-y-1.5 text-xs">
            <div className="p-2.5 rounded-xl bg-blue-500/10 border border-blue-500/20 text-blue-300 font-semibold capitalize">
              Age Group: {activeProfile.age_group.replace('_', ' ')}
            </div>
            <p className="text-[11px] text-zinc-300 leading-relaxed pt-1">
              {ageGuidance}
            </p>
          </div>
        </div>

        {/* Scan-Aware Guidance */}
        <div className="glass-panel p-6 rounded-3xl border border-zinc-800 space-y-3">
          <div className="flex items-center gap-2 text-purple-400">
            <ShieldCheck className="w-5 h-5" />
            <h3 className="text-sm font-bold text-zinc-100">
              {t('wellness.scanTitle', 'Scan-Aware Skin Care')}
            </h3>
          </div>

          {loadingScans ? (
            <p className="text-xs text-zinc-500">Checking recent scans...</p>
          ) : !scanGuidance ? (
            <div className="space-y-2 pt-1">
              <p className="text-xs text-zinc-400">
                {t('wellness.noScansNotice', 'Run a scan to get scan-based tips')}
              </p>
              <button
                type="button"
                onClick={() => onNavigate ? onNavigate('/patient/scan') : (window.location.href = '/patient/scan')}
                className="w-full py-2 px-3 bg-purple-500/10 hover:bg-purple-500/20 border border-purple-500/30 text-purple-300 rounded-xl text-xs font-semibold flex items-center justify-center gap-1.5 transition"
              >
                <span>{t('wellness.runScanBtn', 'Go to Scanner')}</span>
                <ExternalLink className="w-3.5 h-3.5" />
              </button>
            </div>
          ) : (
            <div className="space-y-2 text-xs">
              <div className={`p-2.5 rounded-xl border flex items-center gap-2 ${
                scanGuidance.level === 'elevated'
                  ? 'bg-rose-950/40 border-rose-500/40 text-rose-300'
                  : 'bg-emerald-950/40 border-emerald-500/40 text-emerald-300'
              }`}>
                {scanGuidance.level === 'elevated' ? (
                  <ShieldAlert className="w-4 h-4 shrink-0 text-rose-400" />
                ) : (
                  <ShieldCheck className="w-4 h-4 shrink-0 text-emerald-400" />
                )}
                <span className="font-semibold">{scanGuidance.headline}</span>
              </div>
              <p className="text-[11px] text-zinc-300 leading-relaxed">
                {scanGuidance.body}
              </p>
            </div>
          )}
        </div>

      </div>

      {/* AI Assistant Explanation Action */}
      <div className="glass-panel p-6 rounded-3xl border border-zinc-800 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-full bg-purple-500/10 flex items-center justify-center text-purple-400">
              <Bot className="w-4 h-4" />
            </div>
            <div>
              <h3 className="text-sm font-bold text-zinc-100">
                {t('wellness.explainPlan', 'Explain my plan')}
              </h3>
              <p className="text-xs text-zinc-400">
                Receive an AI-synthesized explanation of why this nutrition & UV regimen fits your profile.
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={handleExplainPlan}
            disabled={isExplaining}
            className="px-4 py-2 bg-purple-600 hover:bg-purple-500 disabled:opacity-50 text-white rounded-xl text-xs font-semibold flex items-center justify-center gap-2 transition self-start sm:self-auto shrink-0 shadow-lg shadow-purple-600/20"
          >
            <Sparkles className="w-3.5 h-3.5" />
            {isExplaining ? t('wellness.explaining', 'Generating explanation...') : t('wellness.explainPlan', 'Explain my plan')}
          </button>
        </div>

        {aiError && (
          <div className="p-3 bg-zinc-900 border border-zinc-800 rounded-2xl text-xs text-zinc-400 flex items-center gap-2">
            <AlertCircle className="w-4 h-4 text-amber-400 shrink-0" />
            <span>{aiError}</span>
          </div>
        )}

        {aiExplanation && (
          <div className="p-4 rounded-2xl bg-purple-950/20 border border-purple-500/30 text-xs text-purple-200 space-y-2 leading-relaxed">
            <div className="font-semibold text-purple-300 flex items-center gap-1.5">
              <Bot className="w-3.5 h-3.5" /> AI Wellness Consultation:
            </div>
            <div className="whitespace-pre-line text-zinc-300">
              {aiExplanation}
            </div>
          </div>
        )}
      </div>

      {/* Required Single Grey Disclaimer Line */}
      <div className="text-center pt-2 pb-6">
        <p className="text-xs text-zinc-500">
          {t('wellness.disclaimer', 'General wellness tips based on your profile. Not medical advice.')}
        </p>
      </div>

    </div>
  );
};
export default DietPlan;
