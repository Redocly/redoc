import { isEnumType } from 'graphql';

import type {
  GraphQLEnumType,
  GraphQLInputObjectType,
  GraphQLInterfaceType,
  GraphQLObjectType,
} from 'graphql';

export function isEveryMemberDeprecated(
  type: GraphQLObjectType | GraphQLInterfaceType | GraphQLInputObjectType | GraphQLEnumType,
): boolean {
  const members = isEnumType(type) ? type.getValues() : Object.values(type.getFields());
  return members.length > 0 && members.every((member) => !!member.deprecationReason);
}
