<template>
  <div>
    <header class="topbar">
      <NuxtLink to="/" class="brand">Coronel Planner</NuxtLink>
      <nav class="nav">
        <NuxtLink to="/" class="nav-link">Products</NuxtLink>
        <NuxtLink to="/tree" class="nav-link">Tree</NuxtLink>
      </nav>
    </header>
    <main class="container">
      <NuxtPage />
    </main>
    <ClientOnly>
      <AiChatPanel />
    </ClientOnly>
  </div>
</template>
