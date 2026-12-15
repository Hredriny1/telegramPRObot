<script lang="ts">
  import { fade } from 'svelte/transition'
  import { onMount } from 'svelte'

  let { onSkip, onLogin }: { onSkip: () => void; onLogin: (email: string, pass: string) => void } = $props()

  let mode = $state<'login' | 'register'>('login')
  let email = $state('')
  let password = $state('')
  let error = $state('')
  let connected = $state(false)
  let checking = $state(true)

  onMount(async () => {
    try {
      const res = await fetch('https://telegramprobot-production.up.railway.app/health', { method: 'GET' })
      connected = res.ok
    } catch {
      connected = false
    }
    checking = false
  })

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
    {#if checking}
      <div class="text-center text-white/50 text-sm">Проверка подключения...</div>
    {:else if !connected}
      <div class="text-center">
        <div class="text-red-400 text-sm mb-4">Бот не подключён</div>
        <button onclick={onSkip} class="px-6 py-2 rounded-lg bg-white/10 text-white/50 text-xs">Пропустить</button>
      </div>
    {:else}
      <div class="text-center mb-8">
        <div class="text-2xl font-semibold text-white mb-2">Авторизация</div>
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
          Пропустить
        </button>
      </div>
    {/if}
  </div>
</div>
