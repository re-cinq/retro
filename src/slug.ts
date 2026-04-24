// Memorable two-word slugs, e.g. "brave-otter".
// Collision space ≈ adjectives.length × animals.length. The slug is not a
// secret — security comes from the password — so low entropy is fine; if two
// people land on the same slug they're just sharing a WebRTC room, and with
// different passwords their data stays isolated.

const adjectives =
  'brave bright calm cheery chipper clever cozy crisp curious dapper dashing dreamy eager earnest electric epic fair fancy fast fearless fluffy frosty funny genial gentle giant glad glowing golden graceful grand happy heroic hidden honest hopeful humble jolly joyful keen kind lively lofty loyal lucky magic mellow merry mighty misty nimble noble peaceful plucky plush polished polite proud quick quiet quirky radiant rapid rare regal robust rosy royal rustic serene sharp shiny silent silky silly sleepy smooth snappy snug soft spirited spry stealthy stellar sturdy sunny supple swift tender tidy tiny tranquil trusty vivid warm wise witty zealous zesty'.split(
    ' ',
  );

const animals =
  'badger bear beaver beetle bison camel cheetah chimp cobra condor coyote crab crane cricket crow deer dolphin dove dragonfly duck eagle eel falcon ferret finch flamingo fox frog gazelle gecko gerbil giraffe goat goose gopher hamster hare hawk hedgehog heron hippo horse impala jackal jaguar jay kestrel kingfisher koala koi lark lemur leopard lion llama lynx magpie mantis marmot meerkat mink mole mongoose moose mouse narwhal newt ocelot octopus opossum orca oryx osprey ostrich otter owl panda panther parrot peacock pelican penguin pheasant pig pigeon platypus pony porpoise puffin puma python quail quokka rabbit raccoon ram raven robin salmon seal shark sheep skunk sloth snail snake sparrow squid squirrel stag stoat swan tapir tiger toad trout turtle viper vole walrus weasel whale wolf wombat yak zebra'.split(
    ' ',
  );

function pick<T>(list: readonly T[]): T {
  return list[Math.floor(Math.random() * list.length)];
}

export function randomSlug(): string {
  return `${pick(adjectives)}-${pick(animals)}`;
}
