<script lang="ts">
  import { fade } from 'svelte/transition'

  let { onSkip, onLogin }: { onSkip: () => void; onLogin: (email: string, pass: string) => void } = $props()

  let mode = $state<'login' | 'register'>('login')
  let email = $state('')
  let password = $state('')
  let error = $state('')

  const submit = () => {
    if (!email.trim() || !password.trim()) {
      error = 'Заполните все поля'
      return
    }
    error = ''
    onLogin(email, password)
  }
</script>

<div class="fixed inset-0 z-[200] flex items-center justify-center bg-[#0a0a0a]" transition:fade={{ duration: 200 }}>
  <div class="w-full max-w-[380px] px-6">
    <div class="text-center mb-8">
      <div class="text-2xl font-semibold text-white mb-2">Open WebUI</div>
      <div class="text-sm text-white/50">{mode === 'login' ? 'Вход' : 'Регистрация'}</div>
    </div>

    <div class="space-y-3">
      <input
        type="email"
        bind:value={email}
        placeholder="Email"
        class="w-full px-4 py-3 rounded-xl bg-white/5 border border-white/10 text-white placeholder-white/30 text-sm focus:outline-none focus:border-white/30"
      />
      <input
        type="password"
        bind:value={password}
        placeholder="Пароль"
        class="w-full px-4 py-3 rounded-xl bg-white/5 border border-white/10 text-white placeholder-white/30 text-sm focus:outline-none focus:border-white/30"
        onkeydown={(e) => e.key === 'Enter' && submit()}
      />
      {#if error}
        <div class="text-xs text-red-400">{error}</div>
      {/if}
      <button
        onclick={submit}
        class="w-full py-3 rounded-xl bg-white text-black text-sm font-medium hover:bg-white/90 transition"
      >
        {mode === 'login' ? 'Войти' : 'Зарегистрироваться'}
      </button>
    </div>

    <div class="mt-4 text-center">
      <button
        onclick={() => { mode = mode === 'login' ? 'register' : 'login'; error = '' }}
        class="text-xs text-white/40 hover:text-white/60"
      >
        {mode === 'login' ? 'Нет аккаунта? Регистрация' : 'Уже есть аккаунт? Войти'}
      </button>
    </div>

    <div class="mt-8 text-center">
      <button
        onclick={onSkip}
        class="px-6 py-2 rounded-lg bg-white/10 text-white/50 text-xs hover:bg-white/15 hover:text-white/70 transition"
      >
        Пропуск
      </button>
    </div>
  </div>
</div>
