import z from 'zod';
import { zodResolver } from '@hookform/resolvers/zod';
import { useForm } from 'react-hook-form';
import { useRegisterCustomer, useRegisterOffice, getGetCurrentUserQueryKey } from '@workspace/api-client-react';
import { useQueryClient } from '@tanstack/react-query';
import { useI18n, categoriesMap } from '@/lib/i18n';
import { Link, useLocation } from 'wouter';
import { Form, FormControl, FormField, FormItem, FormLabel, FormMessage } from '@/components/ui/form';
import { Input } from '@/components/ui/input';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Building2, User, Eye, EyeOff } from 'lucide-react';
import { useState, useEffect } from 'react';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { captureSessionToken } from '@/lib/sessionToken';
import { Checkbox } from '@/components/ui/checkbox';
import { trackFunnelRegistrationStarted, trackFunnelRegistrationCompleted } from '@/lib/analytics';
import { useToast } from '@/hooks/use-toast';

function makeCustomerSchema(t: (k: string) => string) {
  return z.object({
    name: z.string()
      .min(1, t('validation.name_required'))
      .min(2, t('validation.name_min')),
    email: z.string()
      .min(1, t('validation.email_required'))
      .email(t('validation.email_invalid')),
    password: z.string()
      .min(1, t('validation.password_required'))
      .min(6, t('validation.password_min_6')),
    phone: z.string()
      .refine(val => val === '' || /^\+?[\d\s\-]+$/.test(val), {
        message: t('validation.phone_invalid'),
      })
      .optional(),
    termsAccepted: z.boolean().refine((v) => v === true, {
      message: t('auth.terms_error'),
    }),
  });
}

function makeOfficeSchema(t: (k: string) => string) {
  return z.object({
    officeName: z.string()
      .min(1, t('validation.office_name_required'))
      .min(2, t('validation.office_name_min')),
    email: z.string()
      .min(1, t('validation.email_required'))
      .email(t('validation.email_invalid')),
    password: z.string()
      .min(1, t('validation.password_required'))
      .min(6, t('validation.password_min_6')),
    whatsapp: z.string()
      .min(1, t('validation.whatsapp_required'))
      .min(5, t('validation.whatsapp_min')),
    city: z.string()
      .min(1, t('validation.city_required'))
      .min(2, t('validation.city_min')),
    category: z.enum([
      'translation', 'legal', 'marketing', 'development', 'design',
      'real_estate', 'company_formation', 'business_consulting',
      'accounting', 'social_media_management',
      'healthcare', 'manufacturing', 'education',
    ] as const),
    providerType: z.enum(['office', 'freelancer'], {
      required_error: t('validation.provider_type_required'),
      invalid_type_error: t('validation.provider_type_required'),
    }),
    termsAccepted: z.boolean().refine((v) => v === true, {
      message: t('auth.terms_error'),
    }),
  });
}

const RequiredMark = () => (
  <span className="text-destructive ms-0.5" aria-hidden="true">*</span>
);

// ──────────────────────────────────────────────────────────
// Customer registration
// ──────────────────────────────────────────────────────────
export function RegisterCustomer() {
  const { t, language } = useI18n();
  const [, setLocation] = useLocation();
  const [showPassword, setShowPassword] = useState(false);
  const { toast } = useToast();
  const queryClient = useQueryClient();

  const registerMutation = useRegisterCustomer({
    mutation: {
      onSuccess: (data) => {
        captureSessionToken(data);
        queryClient.invalidateQueries({ queryKey: getGetCurrentUserQueryKey() });
        toast({
          title: t('auth.register_customer_success_title'),
          description: t('auth.register_customer_success_desc'),
        });
        setLocation('/discover');
      }
    }
  });

  const form = useForm({
    resolver: (...args: Parameters<ReturnType<typeof zodResolver>>) =>
      zodResolver(makeCustomerSchema(t))(...args),
    defaultValues: {
      name: '',
      email: '',
      password: '',
      phone: '',
      termsAccepted: false,
    }
  });

  const onSubmit = (data: z.infer<ReturnType<typeof makeCustomerSchema>>) => {
    registerMutation.mutate({ data });
  };

  useEffect(() => { form.clearErrors(); }, [language]); // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <div className="flex flex-1 items-center justify-center p-4 py-12 bg-muted/20">
      <Card className="w-full max-w-md shadow-xl border-border/50">
        <CardHeader className="space-y-3 text-center pt-8">
          <div className="mx-auto w-12 h-12 rounded-full bg-primary/10 text-primary flex items-center justify-center mb-2">
            <User size={24} />
          </div>
          <CardTitle className="text-2xl font-serif">{t('auth.register_customer')}</CardTitle>
          <CardDescription>
            {t('auth.register_customer_tagline')}
          </CardDescription>
        </CardHeader>
        <CardContent className="pb-8">
          {registerMutation.error && (
            <Alert variant="destructive" className="mb-6">
              <AlertDescription>
                {registerMutation.error.data?.error || t('common.error')}
              </AlertDescription>
            </Alert>
          )}

          <Form {...form}>
            <form onSubmit={form.handleSubmit(onSubmit as any)} className="space-y-5">
              <FormField
                control={form.control}
                name="name"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>{t('auth.name')} <RequiredMark /></FormLabel>
                    <FormControl>
                      <Input autoComplete="name" autoFocus {...field} />
                    </FormControl>
                    <FormMessage />
                  </FormItem>
                )}
              />

              <FormField
                control={form.control}
                name="email"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>{t('auth.email')} <RequiredMark /></FormLabel>
                    <FormControl>
                      <Input type="email" dir="ltr" className="text-left" autoComplete="email" {...field} />
                    </FormControl>
                    <FormMessage />
                  </FormItem>
                )}
              />

              <FormField
                control={form.control}
                name="phone"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>{t('auth.phone')} <span className="text-muted-foreground text-xs font-normal ms-1">{t('common.optional')}</span></FormLabel>
                    <FormControl>
                      <Input type="tel" dir="ltr" className="text-left" autoComplete="tel" {...field} />
                    </FormControl>
                    <FormMessage />
                  </FormItem>
                )}
              />

              <FormField
                control={form.control}
                name="password"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>{t('auth.password')} <RequiredMark /></FormLabel>
                    <FormControl>
                      <div className="relative">
                        <Input type={showPassword ? 'text' : 'password'} dir="ltr" className="text-left pr-12" autoComplete="new-password" {...field} />
                        <button
                          type="button"
                          tabIndex={-1}
                          className="absolute inset-y-0 right-0 h-11 w-11 flex items-center justify-center text-muted-foreground hover:text-foreground transition-colors cursor-pointer xl:h-9 xl:w-9"
                          aria-label={showPassword ? t('auth.hidePasswordLabel') : t('auth.showPasswordLabel')}
                          onClick={() => setShowPassword(v => !v)}
                        >
                          {showPassword ? <EyeOff size={16} /> : <Eye size={16} />}
                        </button>
                      </div>
                    </FormControl>
                    <FormMessage />
                  </FormItem>
                )}
              />

              {/* Terms checkbox — error shown below the full row, not inline */}
              <FormField
                control={form.control}
                name="termsAccepted"
                render={({ field }) => (
                  <FormItem className="space-y-2 pt-1">
                    <div className="flex flex-row items-start gap-3">
                      <FormControl>
                        <Checkbox
                          checked={field.value}
                          onCheckedChange={field.onChange}
                          className="mt-0.5"
                          data-testid="checkbox-customer-terms-accepted"
                        />
                      </FormControl>
                      <FormLabel className="font-normal cursor-pointer leading-relaxed">
                        {t('auth.terms_accept_intro')}{' '}
                        <Link href="/terms" className="text-primary underline hover:no-underline">
                          {t('auth.terms_link_label')}
                        </Link>
                        {' '}{t('auth.terms_and')}{' '}
                        <Link href="/privacy" className="text-primary underline hover:no-underline">
                          {t('auth.privacy_link_label')}
                        </Link>
                      </FormLabel>
                    </div>
                    <FormMessage className="ps-7" />
                  </FormItem>
                )}
              />

              <Button type="submit" className="w-full mt-2" size="lg" disabled={registerMutation.isPending}>
                {registerMutation.isPending ? t('common.loading') : t('common.register')}
              </Button>
            </form>
          </Form>

          <p className="mt-3 text-center text-xs text-muted-foreground">
            <span className="text-destructive">*</span> {t('auth.required_fields')}
          </p>

          <div className="mt-6 text-center text-sm">
            <p className="text-muted-foreground">
              {t('auth.have_account')}{' '}
              <Link href="/login/customer" className="text-primary font-medium hover:underline">
                {t('common.login')}
              </Link>
            </p>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}

// ──────────────────────────────────────────────────────────
// Office / Freelancer registration
// ──────────────────────────────────────────────────────────
export function RegisterOffice() {
  const { t, language } = useI18n();
  const [, setLocation] = useLocation();
  const [showPassword, setShowPassword] = useState(false);
  const { toast } = useToast();

  useEffect(() => {
    try { trackFunnelRegistrationStarted(); } catch { /* never block */ }
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const queryClient = useQueryClient();

  const registerMutation = useRegisterOffice({
    mutation: {
      onSuccess: (data) => {
        captureSessionToken(data);
        queryClient.invalidateQueries({ queryKey: getGetCurrentUserQueryKey() });
        try { trackFunnelRegistrationCompleted(); } catch { /* never block */ }
        toast({
          title: t('auth.register_office_success_title'),
          description: t('auth.register_office_success_desc'),
        });
        setLocation('/office/dashboard');
      }
    }
  });

  const form = useForm({
    resolver: (...args: Parameters<ReturnType<typeof zodResolver>>) =>
      zodResolver(makeOfficeSchema(t))(...args),
    defaultValues: {
      officeName: '',
      email: '',
      password: '',
      whatsapp: '',
      city: '',
      category: 'translation' as any,
      providerType: 'office' as any,
      termsAccepted: false,
    }
  });

  const onSubmit = (data: z.infer<ReturnType<typeof makeOfficeSchema>>) => {
    registerMutation.mutate({ data });
  };

  const providerType = form.watch('providerType');

  useEffect(() => { form.clearErrors(); }, [language]); // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <div className="flex flex-1 items-center justify-center p-4 py-12 bg-muted/20">
      <Card className="w-full max-w-xl shadow-xl border-border/50">
        <CardHeader className="space-y-3 text-center pt-8">
          <div className="mx-auto w-12 h-12 rounded-full bg-primary/10 text-primary flex items-center justify-center mb-2">
            <Building2 size={24} />
          </div>
          <CardTitle className="text-2xl font-serif">{t('auth.register_office')}</CardTitle>
          <CardDescription>
            {t('auth.register_office_tagline')}
          </CardDescription>
        </CardHeader>
        <CardContent className="pb-8">
          {registerMutation.error && (
            <Alert variant="destructive" className="mb-6">
              <AlertDescription>
                {registerMutation.error.data?.error || t('common.error')}
              </AlertDescription>
            </Alert>
          )}

          <Form {...form}>
            <form onSubmit={form.handleSubmit(onSubmit as any)} className="space-y-5">

              <FormField
                control={form.control}
                name="providerType"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>{t('provider.type_label')} <RequiredMark /></FormLabel>
                    <div className="grid grid-cols-2 gap-3 mt-1">
                      <button
                        type="button"
                        onClick={() => field.onChange('office')}
                        className={`flex flex-col items-center gap-2 p-4 rounded-xl border-2 transition-all text-sm font-medium cursor-pointer ${
                          field.value === 'office'
                            ? 'border-primary bg-primary/5 text-primary'
                            : 'border-border/60 text-muted-foreground hover:border-primary/40'
                        }`}
                      >
                        <Building2 size={24} />
                        <span>{t('provider.office')}</span>
                        <span className="text-[11px] font-normal opacity-70 text-center leading-snug">
                          {t('provider.doc_guidance_office')}
                        </span>
                      </button>
                      <button
                        type="button"
                        onClick={() => field.onChange('freelancer')}
                        className={`flex flex-col items-center gap-2 p-4 rounded-xl border-2 transition-all text-sm font-medium cursor-pointer ${
                          field.value === 'freelancer'
                            ? 'border-primary bg-primary/5 text-primary'
                            : 'border-border/60 text-muted-foreground hover:border-primary/40'
                        }`}
                      >
                        <User size={24} />
                        <span>{t('provider.freelancer')}</span>
                        <span className="text-[11px] font-normal opacity-70 text-center leading-snug">
                          {t('provider.doc_guidance_freelancer')}
                        </span>
                      </button>
                    </div>
                    <FormMessage />
                  </FormItem>
                )}
              />

              <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
                <FormField
                  control={form.control}
                  name="officeName"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>
                        {providerType === 'freelancer' ? t('auth.freelancer_name') : t('auth.office_name')} <RequiredMark />
                      </FormLabel>
                      <FormControl>
                        <Input autoComplete="organization" {...field} />
                      </FormControl>
                      <FormMessage />
                    </FormItem>
                  )}
                />

                <FormField
                  control={form.control}
                  name="category"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>{t('auth.category')} <RequiredMark /></FormLabel>
                      <Select onValueChange={field.onChange} defaultValue={field.value}>
                        <FormControl>
                          <SelectTrigger>
                            <SelectValue placeholder={t('auth.category')} />
                          </SelectTrigger>
                        </FormControl>
                        <SelectContent className="max-h-56">
                          {Object.entries(categoriesMap).filter(([key]) => key !== 'other').map(([key, labels]) => (
                            <SelectItem key={key} value={key}>
                              {labels[language]}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                      <FormMessage />
                    </FormItem>
                  )}
                />

                <FormField
                  control={form.control}
                  name="email"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>{t('auth.email')} <RequiredMark /></FormLabel>
                      <FormControl>
                        <Input type="email" dir="ltr" className="text-left" autoComplete="email" {...field} />
                      </FormControl>
                      <FormMessage />
                    </FormItem>
                  )}
                />

                <FormField
                  control={form.control}
                  name="whatsapp"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>{t('dashboard.whatsapp')} <RequiredMark /></FormLabel>
                      <FormControl>
                        <Input type="tel" dir="ltr" className="text-left" autoComplete="tel" {...field} />
                      </FormControl>
                      <FormMessage />
                    </FormItem>
                  )}
                />

                <FormField
                  control={form.control}
                  name="city"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>{t('auth.city')} <RequiredMark /></FormLabel>
                      <FormControl>
                        <Input {...field} />
                      </FormControl>
                      <FormMessage />
                    </FormItem>
                  )}
                />

                <FormField
                  control={form.control}
                  name="password"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>{t('auth.password')} <RequiredMark /></FormLabel>
                      <FormControl>
                        <div className="relative">
                          <Input type={showPassword ? 'text' : 'password'} dir="ltr" className="text-left pr-12" autoComplete="new-password" {...field} />
                          <button
                            type="button"
                            tabIndex={-1}
                            className="absolute inset-y-0 right-0 h-11 w-11 flex items-center justify-center text-muted-foreground hover:text-foreground transition-colors cursor-pointer xl:h-9 xl:w-9"
                            aria-label={showPassword ? t('auth.hidePasswordLabel') : t('auth.showPasswordLabel')}
                            onClick={() => setShowPassword(v => !v)}
                          >
                            {showPassword ? <EyeOff size={16} /> : <Eye size={16} />}
                          </button>
                        </div>
                      </FormControl>
                      <FormMessage />
                    </FormItem>
                  )}
                />
              </div>

              {/* Terms checkbox — error shown below the full row, not inline */}
              <FormField
                control={form.control}
                name="termsAccepted"
                render={({ field }) => (
                  <FormItem className="space-y-2 pt-1">
                    <div className="flex flex-row items-start gap-3">
                      <FormControl>
                        <Checkbox
                          checked={field.value}
                          onCheckedChange={field.onChange}
                          className="mt-0.5"
                          data-testid="checkbox-terms-accepted"
                        />
                      </FormControl>
                      <FormLabel className="font-normal cursor-pointer leading-relaxed">
                        {t('auth.terms_accept_intro')}{' '}
                        <Link href="/terms" className="text-primary underline hover:no-underline">
                          {t('auth.terms_link_label')}
                        </Link>
                        {' '}{t('auth.terms_and')}{' '}
                        <Link href="/privacy" className="text-primary underline hover:no-underline">
                          {t('auth.privacy_link_label')}
                        </Link>
                      </FormLabel>
                    </div>
                    <FormMessage className="ps-7" />
                  </FormItem>
                )}
              />

              <div className="pt-2">
                <Button type="submit" className="w-full" size="lg" disabled={registerMutation.isPending}>
                  {registerMutation.isPending ? t('common.loading') : t('auth.register_office')}
                </Button>
              </div>
            </form>
          </Form>

          <p className="mt-3 text-center text-xs text-muted-foreground">
            <span className="text-destructive">*</span> {t('auth.required_fields')}
          </p>

          <div className="mt-6 text-center text-sm">
            <p className="text-muted-foreground">
              {t('auth.have_account')}{' '}
              <Link href="/login/office" className="text-primary font-medium hover:underline">
                {t('common.login')}
              </Link>
            </p>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
